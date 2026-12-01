# AgentTeams 端到端验收套件

用真实浏览器把转写后的前端（`apps/web-antdv-next`，`--mode agentteams`）从头到尾点一遍，后端用 `apps/agentteams-mock`（模拟后端，数据全是假的）。验收口径是「操作结果与原版一致」，所以每条用例断言的是**结果**：界面变了、刷新后还在、后端真的存下了，而不是「按钮存在」。

用例清单（编号、前置、步骤、期望、对应文件）见 [`agentteams-docs/acceptance/cases.md`](../../agentteams-docs/acceptance/cases.md)。

## 怎么跑

不需要装任何东西：用的是仓库里已有的 `playwright`（从 `playwright/test` 引入，没有也不需要 `@playwright/test`），浏览器用本机已有的 chromium headless shell。

```bash
cd apps/agentteams-e2e

# 整套
AT_E2E_CHROMIUM=$HOME/.cache/ms-playwright/chromium_headless_shell-1223/chrome-headless-shell-linux64/chrome-headless-shell \
  ../../node_modules/.bin/playwright test

# 只跑一个文件 / 一条用例
../../node_modules/.bin/playwright test tests/08-files.spec.ts
../../node_modules/.bin/playwright test -g "CH-04"

# 类型检查
../../node_modules/.bin/tsc --noEmit -p .
```

整套约 130 条，串行执行，一轮十几分钟。

### 环境变量

| 变量 | 默认值 | 作用 |
| --- | --- | --- |
| `AT_E2E_MOCK_PORT` | `18850` | 模拟后端端口 |
| `AT_E2E_WEB_PORT` | `6050` | 前端开发服务端口 |
| `AT_E2E_CHROMIUM` | 不设 = Playwright 默认 | 浏览器可执行文件路径（本机没装默认浏览器时必须设） |

### 两个服务谁来起

`playwright.config.ts` 的 `webServer` 会自动起两个服务，跑完自动停：

1. 模拟后端：`pnpm -C ../agentteams-mock start`（端口取 `AT_E2E_MOCK_PORT`）
2. 前端：`pnpm -C ../web-antdv-next exec vite --mode agentteams --port <AT_E2E_WEB_PORT> --strictPort` （`VITE_AT_MOCK_TARGET` 指向上面的模拟后端）

`reuseExistingServer: true`：这两个端口上已经有服务在听就直接复用，不会再起，也不会去停它。想自己起着服务反复调试时，先手动起好再跑测试即可。

## 目录

```
playwright.config.ts   单个 chromium 项目，workers: 1，retries: 1
support/
  env.ts               端口、地址、浏览器路径
  app.ts               扩展后的 test（每条用例前复位模拟后端、收集页面未捕获异常）、登录、菜单
  mock.ts              模拟后端控制面 /__mock/* 的封装（读状态、读请求记录、注入消息、注入故障）
  files.ts             文件页的公共操作
  fixtures.ts          读取 fixtures/ 下的样例文件
  global-setup.ts      开跑前预热开发服务（见下方「已知的环境问题」）
fixtures/              上传用的样例：hello.txt、sample.bin、e2e-skill.zip（及其源文件）
tests/
  01-auth.spec.ts          登录与会话（A-*）
  02-smoke.spec.ts         逐页冒烟 × 三种角色（S-*）
  03-config-models.spec.ts 配置保存 · 模型（C-M-*）
  04-config-tools.spec.ts  配置保存 · 工具 MCP（C-T-*）
  05-config-skills.spec.ts 配置保存 · 技能（C-S-*）
  06-config-managers.spec.ts 配置保存 · Manager（C-G-*）
  07-readonly.spec.ts      只读权限（RO-*）
  08-files.spec.ts         文件上传下载（F-*）
  09-replay.spec.ts        会话回放（R-*）
  10-chat.spec.ts          聊天切房、断线重连、会话内上传下载（CH-*）
  11-team-agents.spec.ts   配置保存 · 团队与Agent（TA-*）
```

## 写用例的约定

- **每条用例互不依赖**：用例开始前自动 `POST /__mock/reset`，模拟后端回到种子数据。所以必须串行（`workers: 1`），不要改成并行。
- **验证「真的生效」的固定套路**：界面操作 → 界面显示新值 → `page.reload()` 后仍是新值 → 读 `/__mock/requests?route=…` 确认写请求的状态码 → 读 `/__mock/state/<slice>` （或存储桶对象、房间事件）确认后端存下的内容。
- **选择器**用角色、文字、`data-testid`，不用样式类名。
- **账号**：`admin/admin123`（管理员）、`operator/operator123`（团队成员）、`viewer/viewer123`（观察者）。大多数用例用 `openAs()` 直接调登录接口拿会话；**聊天用例必须从登录页登录** （`loginThroughUi()`），只调登录接口不会建立对话连接。
- **断线怎么造**：让模拟后端把「拉取新消息」的请求全部掐断（`addMockFault({ route: 'matrix.sync', action: 'drop' })`），恢复用 `clearMockFaults()`。浏览器自带的「离线」开关掐不断已经发出去的长轮询，不要用。
- **原版就没有的行为不要断言**。写断言前先到原版源码里确认； `agentteams-docs/parity/*.md` 里登记过的偏差不算问题。例如：工具（MCP）页与技能页原版前端不按级别隐藏按钮、靠服务端 403 拒绝，且 403 时原版也会留下一个未捕获的请求异常，所以这几条不断言「没有页面异常」。
- **发现应用或模拟后端的问题**：不要为了变绿改断言。用 `test.fail()` / `test.fixme()` 加一句原因，并在 `cases.md` 里写上复现步骤。
- **还没验证过的场景**用 `test.fixme` 占位，注释里写前置 / 步骤 / 期望。

## 已知的环境问题

- **`504 Outdated Optimize Dep`**：多个开发服务共用 `node_modules/.vite` 缓存，别人重启服务或页面第一次用到某个依赖时，Vite 会重新预构建并让已打开的页面整页重载，正在跑的那条用例可能失败。应对：`retries: 1`；`global-setup.ts` 开跑前把已知的懒加载依赖先取一遍；仍然连续失败时重启前端开发服务再跑。
- **首次打开页面慢**：开发服务现编译，所以页面首个断言给了 90 秒。
- **聊天页与「团队与Agent」页编写这批用例时还在转写**：`10-chat.spec.ts`、 `11-team-agents.spec.ts` 里已通过的用例是按当时的页面写的，页面定稿后要整组重跑； `02-smoke.spec.ts` 的 S-17 ~ S-20 在页面还是「尚未转写」占位时会记为跳过。

## 重新生成样例文件

`fixtures/e2e-skill.zip` 由 `fixtures/e2e-skill/` 下两个文件打包（不压缩、时间固定，保证每次生成的字节相同）：

```bash
cd fixtures && python3 - <<'EOF'
import zipfile
with zipfile.ZipFile('e2e-skill.zip', 'w', zipfile.ZIP_STORED) as z:
    for name in ('SKILL.md', 'notes.md'):
        info = zipfile.ZipInfo(name, date_time=(2026, 1, 1, 0, 0, 0))
        z.writestr(info, open(f'e2e-skill/{name}', 'rb').read())
EOF
```

`sample.bin` 是 1024 字节的固定二进制内容（0 ~ 255 循环），`hello.txt` 是 67 字节的文本。改了它们，对应用例里比较字节的断言会自动跟着变，不用改测试。
