import { HomePage } from './components/HomePage';
import { CreateTree } from './components/CreateTree';
import { parseRoute } from './utils/treeRoute';

// 按 URL 分发页面。整页跳转切换（window.location），不做客户端路由
export default function App() {
  const route = parseRoute(window.location.pathname, window.location.hash);
  switch (route.kind) {
    case 'create':
      return <CreateTree />;
    default:
      return <HomePage />; // Task 13 加 case 'tree'
  }
}
