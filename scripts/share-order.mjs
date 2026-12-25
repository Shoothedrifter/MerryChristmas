import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const [action, orderId, ...extra] = process.argv.slice(2);
if (!['refund', 'refund-query', 'close'].includes(action) || !orderId || extra.length) {
  console.error('用法：node scripts/share-order.mjs <refund|refund-query|close> <商户订单号>');
  process.exitCode = 2;
} else {
  // 复用项目已有的 TypeScript 加载器，仅在本机进程执行，不挂载 HTTP 入口。
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)), configFile: false, envDir: false,
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    appType: 'custom', logLevel: 'silent',
  });
  try {
    const { manageShareOrder } = await vite.ssrLoadModule('/server/shareOrderOperations.ts');
    console.log(JSON.stringify(await manageShareOrder(action, orderId)));
  } catch (error) {
    // SDK 或存储异常可能含支付数据；只输出本应用登记过的错误码。
    const { HttpError } = await vite.ssrLoadModule('/server/http.ts');
    console.error(error instanceof HttpError
      ? error.code : 'merchant_operation_unconfirmed');
    process.exitCode = 1;
  } finally {
    await vite.close();
  }
}
