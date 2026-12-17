import React from 'react';

interface UIOverlayProps {
  onStart: () => void;
  /** 右下角"制作圣诞树"入口 */
  onCreate: () => void;
  status: 'idle' | 'loading' | 'active' | 'error';
  errorMessage: string | null;
}

export const UIOverlay: React.FC<UIOverlayProps> = ({ onStart, onCreate, status, errorMessage }) => {
  return (
    <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-between p-8 z-10">
      
      {/* Header */}
      <div className="text-center mt-4">
        {/* Updated for Metallic Gold texture */}
        <h1 className="cinematic-text text-4xl md:text-6xl font-bold bg-clip-text text-transparent bg-gradient-to-b from-[#bf953f] via-[#fcf6ba] to-[#b38728] drop-shadow-[0_2px_4px_rgba(0,0,0,0.8)] tracking-wider pb-2">
          Merry Christmas
        </h1>
      </div>

      {/* Middle Status / Start */}
      <div className="pointer-events-auto text-center">
        {status === 'idle' && (
          <div className="space-y-4 animate-fade-in-up">
            <p className="text-gray-300 max-w-md text-center mx-auto mb-6 leading-relaxed font-serif">
              Allow camera access to interact with the tree. <br/>
              Use your hands to control the magic.
              <span className="block mt-4 text-yellow-700/80 text-sm">No camera? Press and hold anywhere to scatter the tree.</span>
            </p>
            <button
              onClick={onStart}
              className="group relative px-8 py-3 bg-transparent overflow-hidden rounded-none border border-yellow-600 transition-all duration-300 hover:bg-yellow-900/30"
            >
              <div className="absolute inset-0 w-0 bg-yellow-600 transition-all duration-[250ms] ease-out group-hover:w-full opacity-20"></div>
              <span className="relative text-yellow-500 group-hover:text-yellow-200 tracking-widest font-bold font-serif uppercase">
                Enter Experience
              </span>
            </button>
          </div>
        )}

        {status === 'loading' && (
          <div className="flex flex-col items-center gap-3">
             <div className="w-12 h-12 border-4 border-yellow-900 border-t-yellow-500 rounded-full animate-spin"></div>
             <p className="text-yellow-600 text-xs tracking-widest uppercase">Initializing Vision...</p>
          </div>
        )}

        {status === 'error' && (
          <div className="bg-red-900/50 border border-red-500 p-4 rounded max-w-md">
            <p className="text-red-200">{errorMessage}</p>
            <p className="mt-2 text-xs text-red-300/80">No camera needed: press and hold anywhere to scatter the tree.</p>
            <button
                onClick={onStart} 
                className="mt-4 text-xs uppercase tracking-widest text-red-300 hover:text-white underline"
            >
                Try Again
            </button>
          </div>
        )}
      </div>

      {/* Footer Instructions (Only show when active) */}
      <div className={`transition-opacity duration-1000 ${status === 'active' ? 'opacity-100' : 'opacity-0'} text-center`}>
         <div className="flex items-center gap-8 text-yellow-400/80 text-xs md:text-sm tracking-widest uppercase font-serif">
            <div className="flex flex-col items-center gap-2">
                <span className="w-8 h-8 rounded-full border border-yellow-500/30 flex items-center justify-center">1</span>
                <span>Open Hand</span>
            </div>
            <div className="w-12 h-[1px] bg-gradient-to-r from-transparent via-yellow-700 to-transparent"></div>
            <div className="flex flex-col items-center gap-2">
                <span className="w-8 h-8 rounded-full border border-yellow-500/30 flex items-center justify-center">2</span>
                <span>Close Fist</span>
            </div>
         </div>
      </div>

      {/* 右下角"制作圣诞树"入口：任何状态都可见（active 时底部的 Open Hand / Close Fist 在中间，这里空着） */}
      <button
        onClick={onCreate}
        className="absolute bottom-6 right-6 pointer-events-auto text-xs uppercase tracking-widest text-yellow-500/80 hover:text-yellow-200 font-serif underline underline-offset-4"
      >
        Create a tree for someone
      </button>
    </div>
  );
};