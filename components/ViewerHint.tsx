import React, { useEffect, useState } from 'react';

// 底部观看提示，挂载 5s 后淡出
export const ViewerHint: React.FC = () => {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setVisible(false), 5000);
    return () => clearTimeout(t);
  }, []);
  return (
    <div
      data-viewer-hint
      className={`absolute bottom-8 inset-x-0 text-center z-10 pointer-events-none font-serif text-yellow-400/80 text-xs md:text-sm tracking-widest uppercase transition-opacity duration-1000 ${visible ? 'opacity-100' : 'opacity-0'}`}
    >
      Hold to scatter · Tap a photo
    </div>
  );
};
