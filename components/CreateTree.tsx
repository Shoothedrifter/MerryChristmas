import React, { useEffect, useRef, useState } from 'react';
import { ApiError, createTree } from '../services/treeApi';
import { treeEditPath } from '../utils/treeRoute';
import { TREE_STYLES, TREE_STYLE_NAMES, TREE_STYLE_PREVIEW, type TreeStyle } from '../utils/treeStyles';

// /create：先进选择页挑风格，点中才调 API 建一棵带 style 的空树，拿到 editKey 后整页跳到编辑页。
// 建树是有副作用的，index.tsx 开着 StrictMode，dev 下 effect 会跑两遍——必须用 ref 守住"已在进行"，否则会建出两棵树。
// 风格建完还能在编辑页改（下拉），这里只是把"进门先选风格"的仪式感做出来；预览图是静态截图，实时 3D 预览太重
export const CreateTree: React.FC = () => {
  const [status, setStatus] = useState<'choosing' | 'creating' | 'error'>('choosing');
  const [picked, setPicked] = useState<TreeStyle | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const inFlight = useRef(false);

  useEffect(() => {
    if (status !== 'creating' || !picked || inFlight.current) return;
    inFlight.current = true;
    createTree(picked)
      // replace 不留历史：在编辑页按返回不会回到 /create 再建一棵
      .then(({ tree, editKey }) => window.location.replace(treeEditPath(tree.id, editKey, window.location.search)))
      .catch((e: unknown) => {
        console.error(e);
        setError(e);
        setStatus('error');
      });
  }, [status, picked, attempt]);

  const pick = (style: TreeStyle) => {
    setPicked(style);
    setStatus('creating');
  };

  const retry = () => {
    inFlight.current = false;
    setStatus('creating');
    setAttempt((n) => n + 1);
  };

  if (status === 'choosing') {
    return (
      <div className="relative w-full min-h-screen bg-black flex flex-col items-center justify-center gap-8 p-6 font-serif">
        <div className="text-center">
          <h1 className="text-2xl md:text-4xl tracking-widest uppercase text-yellow-100">Choose a tree style</h1>
          <p className="text-sm text-gray-400 mt-3 tracking-wide">Pick a look — you can change it later in the editor.</p>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 md:gap-5 max-w-5xl w-full">
          {TREE_STYLES.map((style) => (
            <button
              key={style}
              type="button"
              onClick={() => pick(style)}
              className="group rounded-lg overflow-hidden border border-white/15 bg-white/[0.04] hover:border-yellow-200/80 hover:bg-white/[0.07] focus-visible:border-yellow-200 focus-visible:outline-none transition-colors duration-200 cursor-pointer"
            >
              <img src={TREE_STYLE_PREVIEW[style]} alt={`${TREE_STYLE_NAMES[style]} tree`} className="w-full aspect-[5/6] object-cover block" />
              <span className="block py-2.5 text-[11px] md:text-xs tracking-[0.2em] uppercase text-gray-300 group-hover:text-yellow-100 transition-colors">
                {TREE_STYLE_NAMES[style]}
              </span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (status === 'creating') {
    return (
      <div className="relative w-full h-screen bg-black flex flex-col items-center justify-center gap-3">
        <div className="w-12 h-12 border-4 border-yellow-900 border-t-yellow-500 rounded-full animate-spin"></div>
        <p className="text-yellow-600 text-xs tracking-widest uppercase">
          Setting up your {picked ? TREE_STYLE_NAMES[picked] : ''} tree…
        </p>
      </div>
    );
  }

  return (
    <div className="relative w-full h-screen bg-black flex flex-col items-center justify-center gap-3 font-serif text-center p-8">
      <p className="text-yellow-500 tracking-widest uppercase text-sm">{"Couldn't set up your tree."}</p>
      {error instanceof ApiError && error.code === 'blob_not_configured' && (
        <p className="text-yellow-700/80 text-sm">The server is missing its storage configuration.</p>
      )}
      <button
        onClick={retry}
        className="mt-4 text-xs uppercase tracking-widest text-yellow-500 hover:text-yellow-200 underline underline-offset-4"
      >
        Try Again
      </button>
    </div>
  );
};
