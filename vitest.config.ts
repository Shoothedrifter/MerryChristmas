import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // 只跑纯逻辑单元测试，不需要 DOM 环境；server 下是 API 的纯函数测试，同样不需要
    environment: 'node',
    include: ['services/**/*.test.ts', 'utils/**/*.test.ts', 'server/**/*.test.ts'],
  },
});
