import { oxlintConfig } from '@vben/oxlint-config';

import { defineConfig } from 'oxlint';

export default defineConfig({
  ...oxlintConfig,
  overrides: [
    ...(oxlintConfig.overrides ?? []),
    {
      // AgentTeams 模块：嵌套三元的括号会被 oxfmt 去掉；测试标题沿用原版
      files: ['apps/web-antdv-next/src/agentteams/**'],
      rules: {
        'unicorn/no-nested-ternary': 'off',
        'vitest/prefer-lowercase-title': 'off',
      },
    },
  ],
});
