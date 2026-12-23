import { HomePage } from './components/HomePage';
import { CreateTree } from './components/CreateTree';
import { TreePage } from './components/TreePage';
import { parseRoute } from './utils/treeRoute';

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
