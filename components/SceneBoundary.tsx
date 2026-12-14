import React from 'react';

interface Props {
  children: React.ReactNode;
}
interface State {
  failed: boolean;
}

// R3F 的 Canvas 在 WebGL 上下文创建失败时会直接 throw（不是走 fallback），
// 没有这层边界整棵 React 树会卸载成白页，标题和按钮都没了。
// class 组件：错误边界只能用 getDerivedStateFromError / componentDidCatch，函数组件没有等价物
export class SceneBoundary extends React.Component<Props, State> {
  state: State = { failed: false };
  static getDerivedStateFromError(): State { return { failed: true }; }
  componentDidCatch(error: unknown) { console.error('3D 场景初始化失败', error); }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="w-full h-full bg-black flex items-center justify-center">
        <p className="text-gray-500 text-sm tracking-widest uppercase">WebGL is not available in this browser.</p>
      </div>
    );
  }
}
