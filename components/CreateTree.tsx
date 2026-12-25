import React, { useEffect, useRef, useState } from 'react';
import { ApiError, createTree } from '../services/treeApi';
import { treeEditPath } from '../utils/treeRoute';

// /create：一进来就调 API 建一棵空树，拿到 editKey 后整页跳到编辑页。
// 建树是有副作用的，index.tsx 开着 StrictMode，dev 下 effect 会跑两遍——必须用 ref 守住"已在进行"，否则会建出两棵树
export const CreateTree: React.FC = () => {
  const [status, setStatus] = useState<'creating' | 'error'>('creating');
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const inFlight = useRef(false);

  useEffect(() => {
    if (inFlight.current) return;
    inFlight.current = true;
    createTree()
      // replace 不留历史：在编辑页按返回不会回到 /create 再建一棵
      .then(({ tree, editKey }) => window.location.replace(treeEditPath(tree.id, editKey, window.location.search)))
      .catch((e: unknown) => {
        console.error(e);
        setError(e);
        setStatus('error');
      });
  }, [attempt]);

  const retry = () => {
    inFlight.current = false;
    setStatus('creating');
    setAttempt((n) => n + 1);
  };

  if (status === 'creating') {
    return (
      <div className="relative w-full h-screen bg-black flex flex-col items-center justify-center gap-3">
        <div className="w-12 h-12 border-4 border-yellow-900 border-t-yellow-500 rounded-full animate-spin"></div>
        <p className="text-yellow-600 text-xs tracking-widest uppercase">Setting up your tree…</p>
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
