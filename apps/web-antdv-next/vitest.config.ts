import process from 'node:process';
import { fileURLToPath } from 'node:url';

import Vue from '@vitejs/plugin-vue';
import VueJsx from '@vitejs/plugin-vue-jsx';
import { defineConfig } from 'vitest/config';

process.env.NODE_ENV = 'test';

const src = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  css: { postcss: { plugins: [] } },
  plugins: [Vue(), VueJsx()],
  resolve: {
    alias: [
      { find: /^@\//, replacement: src('src/agentteams/') },
      { find: /^#\//, replacement: src('src/') },
    ],
  },
  test: {
    environment: 'jsdom',
    include: ['src/agentteams/**/*.test.ts'],
    // antdv-next 及其 @v-c/* 依赖里有不带扩展名的子路径导入
    // （`dayjs/plugin/advancedFormat`），Node 原生 ESM 解析不了；交给 Vite 转换。
    server: { deps: { inline: [/[/\\]antdv-next[/\\]/, /[/\\]@v-c[/\\]/] } },
    setupFiles: ['./vitest.setup.ts'],
  },
});
