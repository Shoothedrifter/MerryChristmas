import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <React.Suspense
      fallback={
        <div className="flex h-screen items-center justify-center bg-black text-xs uppercase tracking-widest text-yellow-600" role="status">
          Loading…
        </div>
      }
    >
      <App />
    </React.Suspense>
  </React.StrictMode>
);
