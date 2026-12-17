import ts from 'typescript';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// Vercel 把 api/**/*.ts 编成 ESM 函数且不打包（package.json 是 "type": "module"），相对导入由 Node 的 ESM loader 在运行时解析，
// 必须带 .js。本地 Vite dev 会自动补扩展名，所以只有线上才会炸——这里照 Vercel 的方式把 api/ server/ utils/ 逐文件转译
// （typescript 的 transpileModule，不 bundle）到 node_modules 下的临时目录（@vercel/blob 这类裸导入要能往上找到 node_modules），
// 再开一个干净的 node 进程真正 import 一遍每个 api 入口。

const ROOT = process.cwd();
const SERVER_DIRS = ['api', 'server', 'utils'];

// 目录下所有非测试的 .ts（recursive readdir 给的是相对路径）
const sources = (dir: string): string[] =>
  readdirSync(path.join(ROOT, dir), { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && !f.endsWith('.d.ts'))
    .map((f) => path.join(dir, f));

describe('api 函数在 Node ESM loader 下能加载（Vercel 不打包的部署方式）', () => {
  let outDir = '';
  beforeAll(() => {
    outDir = mkdtempSync(path.join(ROOT, 'node_modules', '.esm-check-'));
    for (const file of SERVER_DIRS.flatMap(sources)) {
      const { outputText } = ts.transpileModule(readFileSync(path.join(ROOT, file), 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
      });
      const target = path.join(outDir, file.replace(/\.ts$/, '.js'));
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, outputText);
    }
  });
  afterAll(() => {
    rmSync(outDir, { recursive: true, force: true });
  });

  it.each(sources('api'))('%s 能被 import，默认导出是函数', (file) => {
    // 开干净进程：vitest 自己的 import 会走 Vite 的解析器（自动补扩展名），验不出这个问题
    const url = pathToFileURL(path.join(outDir, file.replace(/\.ts$/, '.js'))).href;
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', 'const m = await import(process.argv[1]); if (typeof m.default !== "function") process.exit(2);', url], { encoding: 'utf8' });
    expect(result.status, `node 加载 ${file} 失败：\n${result.stderr}`).toBe(0);
  });

  // Vercel 构建时读入口文件里默认导出的参数列表来决定按 Web 的 (request) 还是 Node 的 (req, res) 调：
  // 入口文件只是 re-export 别处的函数时读不到声明，会被当成 (req, res)——返回的 Response 被丢掉，请求挂到超时。
  it.each(sources('api'))('%s 在文件里声明了单参数的 export default function', (file) => {
    const source = ts.createSourceFile(file, readFileSync(path.join(ROOT, file), 'utf8'), ts.ScriptTarget.Latest, true);
    const isDefaultExport = (s: ts.Statement): s is ts.FunctionDeclaration =>
      ts.isFunctionDeclaration(s) && !!s.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) && !!s.modifiers?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword);
    const fn = source.statements.find(isDefaultExport);
    expect(fn, `${file} 没有在文件里声明 export default function`).toBeDefined();
    expect(fn?.parameters.length, `${file} 的默认导出必须只有 request 一个参数`).toBe(1);
  });
});
