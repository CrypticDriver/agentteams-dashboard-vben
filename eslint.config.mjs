import { defineConfig } from '@vben/eslint-config';

export default defineConfig([
  {
    // AgentTeams 模块在浏览器端通过 Vite define 注入 process.env.*，不能 import node:process
    files: ['apps/web-antdv-next/src/agentteams/**'],
    rules: {
      'n/prefer-global/process': 'off',
    },
  },
]);
