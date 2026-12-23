import { lazy } from 'react';
import { CreateTree } from './components/CreateTree';
import { parseRoute } from './utils/treeRoute';

// 建树页只需要调用 API，3D 舞台和手势依赖等对应页面打开时再加载。
const HomePage = lazy(() => import('./components/HomePage').then(({ HomePage }) => ({ default: HomePage })));
const TreePage = lazy(() => import('./components/TreePage').then(({ TreePage }) => ({ default: TreePage })));

// 按 URL 分发页面。整页跳转切换（window.location），不做客户端路由
export default function App() {
  const route = parseRoute(window.location.pathname, window.location.hash);
  switch (route.kind) {
    case 'create':
      return <CreateTree />;
    case 'tree':
      return <TreePage id={route.id} mode="viewer" />;
    case 'edit':
      return <TreePage id={route.id} mode="editor" editKeyFromHash={route.editKey} />;
    default:
      return <HomePage />;
  }
}
