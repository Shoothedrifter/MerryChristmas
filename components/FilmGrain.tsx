import React from 'react';

// 胶片颗粒感：一层几乎透明的噪点盖在整个画面上。首页和树页面共用，要盖在 Canvas 和 UI 之上
export const FilmGrain: React.FC = () => (
  <div
    className="absolute inset-0 z-20 pointer-events-none opacity-[0.03] mix-blend-overlay"
    style={{ backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noiseFilter'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23noiseFilter)'/%3E%3C/svg%3E")` }}
  />
);
