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
//
// 另外这个运行时只认具名导出的 Web handler（HTTP 方法名或 fetch）：export default 一律按 Node 的 (req, res) 调，返回的 Response 被丢掉、
// 请求挂到超时。本地 Vite dev 走的是 server/devApi.ts 中间件不经过 api/ 入口，这两件事只有线上才暴露得出来。

const ROOT = process.cwd();
const SERVER_DIRS = ['api', 'server', 'utils'];
const WEB_HANDLER = /^(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS|fetch)$/;

// 目录下所有非测试的 .ts（recursive readdir 给的是相对路径）
const sources = (dir: string): string[] =>
  readdirSync(path.join(ROOT, dir), { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && !f.endsWith('.d.ts'))
    .map((f) => path.join(dir, f));

// 入口文件里带 export 的具名导出名（函数声明和 const 声明），以及有没有 export default
function exportsOf(file: string): { names: string[]; hasDefault: boolean } {
  const source = ts.createSourceFile(file, readFileSync(path.join(ROOT, file), 'utf8'), ts.ScriptTarget.Latest, true);
  const names: string[] = [];
  let hasDefault = false;
  for (const s of source.statements) {
    if (!ts.canHaveModifiers(s)) continue;
    const modifiers = ts.getModifiers(s) ?? [];
    if (!modifiers.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) continue;
    if (modifiers.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword)) hasDefault = true;
    if (ts.isFunctionDeclaration(s) && s.name) names.push(s.name.text);
    if (ts.isVariableStatement(s)) for (const d of s.declarationList.declarations) if (ts.isIdentifier(d.name)) names.push(d.name.text);
  }
  return { names, hasDefault };
}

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

  it.each(sources('api'))('%s 的导出在干净 node 进程里都是函数', (file) => {
    // 开干净进程：vitest 自己的 import 会走 Vite 的解析器（自动补扩展名），验不出这个问题
    const url = pathToFileURL(path.join(outDir, file.replace(/\.ts$/, '.js'))).href;
    const script = 'const m = await import(process.argv[1]); const names = Object.keys(m); if (!names.length || names.some((n) => typeof m[n] !== "function")) process.exit(2);';
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', script, url], { encoding: 'utf8' });
    expect(result.status, `node 加载 ${file} 失败：\n${result.stderr}`).toBe(0);
  });

  it.each(sources('api'))('%s 按 HTTP 方法名导出 handler，没有 export default', (file) => {
    const { names, hasDefault } = exportsOf(file);
    expect(names.some((n) => WEB_HANDLER.test(n)), `${file} 没有 export const GET / POST / … 或 fetch`).toBe(true);
    expect(hasDefault || names.some((n) => !WEB_HANDLER.test(n)), `${file} 只能导出 HTTP 方法名（Vercel 把 export default 当成 Node 的 (req, res)）`).toBe(false);
  });
});
