# AgentTeams Dashboard（Vue 3 / Vben 5 版）启动说明

AgentTeams Dashboard v1.4.1（源端提交 `89abfcb0`）的前端转写，落在 Vben 5 的 `apps/web-antdv-next` 里。前端继续按原版 Next.js 代理层的接口契约发请求（`/api/agentteams/*`、`/api/matrix/*`、`/api/auth/*`、`/api/dashboard/*`、`/api/higress/*` 等）；仓库自带一个有状态的模拟服务实现这套契约，所以不依赖任何真实后端就能完整跑起来。

| 位置 | 内容 |
| --- | --- |
| `apps/web-antdv-next/src/agentteams/` | 转写后的模块（目录与原版 `src/` 一一对应） |
| `apps/web-antdv-next/src/views/agentteams/` | 每个页面一个薄路由页 |
| `apps/web-antdv-next/src/router/routes/modules/agentteams.ts` | 模块路由 |
| `apps/agentteams-mock/` | 模拟服务（说明见它自己的 `README.md`） |
| `apps/agentteams-e2e/` | 浏览器验收用例 |
| `agentteams-docs/` | 本目录：启动说明、宿主接入、逐页对照、验收用例 |

## 1. 环境

- Node `^22.18.0 || ^24.0.0`，pnpm `>= 11`（仓库锁定 `pnpm@11.7.0`）。
- 首次在仓库根目录执行 `pnpm install`。

## 2. 独立运行（推荐先这样看效果）

开两个终端，都在仓库根目录：

```bash
# 终端 1：模拟服务，监听 127.0.0.1:8787
pnpm -C apps/agentteams-mock start

# 终端 2：前端，独立运行模式，监听 5998
pnpm -C apps/web-antdv-next dev:at
```

浏览器打开 `http://localhost:5998/`，出现登录页后用下表账号登录。

| 账号 / 密码 | 等级 | 看到的效果 |
| --- | --- | --- |
| `admin` / `admin123` | 3 管理员 | 全部菜单，可改配置 |
| `operator` / `operator123` | 2 团队成员 | 没有「用户」「Managers」，可操作自己有权的资源 |
| `viewer` / `viewer123` | 1 观察者 | 只读：没有「文件」，写操作的按钮禁用或不出现 |

更多账号、种子数据和造场景的控制接口（断线、限流、会话过期等）见 `apps/agentteams-mock/README.md`。模拟服务纯内存，重启即恢复初始数据。

独立运行模式的含义：不登录宿主、不拉后端菜单，只挂 AgentTeams 的路由，侧栏按原版的五组菜单生成。配置在 `apps/web-antdv-next/.env.agentteams`。

常用改动：

| 想做的事 | 做法 |
| --- | --- |
| 换端口 | 模拟服务 `AT_MOCK_PORT=18841 pnpm -C apps/agentteams-mock start`；前端 `VITE_AT_MOCK_TARGET=http://127.0.0.1:18841 pnpm -C apps/web-antdv-next exec vite --mode agentteams --port 6041 --strictPort` |
| 接真实后端 | 把 `VITE_AT_MOCK_TARGET` 指到原版 Dashboard 的地址（开发代理把 `/api`、`/plugins` 转过去） |
| 打生产包 | `pnpm -C apps/web-antdv-next build:at`，产物在 `apps/web-antdv-next/dist`；部署时把 `/api`、`/plugins` 反向代理到后端，其余路径回落到 `index.html` |

## 3. 嵌在宿主里运行

`pnpm -C apps/web-antdv-next dev` 是宿主（yudao）原本的启动方式，AgentTeams 的页面同样已注册，路径都在 `/agentteams/` 下。接入菜单、登录态和权限的做法见 [host-integration.md](./host-integration.md) 与 [host-menu.md](./host-menu.md)。

## 4. 语音输入的资源（可选）

聊天输入框的语音输入在浏览器本地识别，需要一份约 63 MB 的模型和运行时文件，不随仓库提交：

```bash
pnpm -C apps/web-antdv-next prepare:speech
```

- 文件写到 `apps/web-antdv-next/public/speech/ff41770/`，重复执行不会重新下载。
- 模型从 huggingface.co 下载；访问不了时用 `SPEECH_MODEL_DOWNLOAD_BASE_URL` 指到按同样相对路径提供文件的镜像。
- 不执行这一步，其余功能不受影响，只是点语音输入时会提示无法加载。
- 原版把这一步挂在 dev / build 之前自动执行；这里改成手动，是为了不让每次构建都依赖外网。

## 5. 检查与测试

```bash
pnpm -C apps/web-antdv-next typecheck:at   # 只检查 AgentTeams 模块的类型
pnpm -C apps/web-antdv-next test:at        # 模块单元测试（vitest）
pnpm -C apps/agentteams-mock typecheck
pnpm -C apps/agentteams-mock test          # 模拟服务的契约测试
pnpm check:type                            # 全仓库类型检查（提交钩子也会跑）
```

浏览器验收用例的运行方法和用例清单见 [acceptance/cases.md](./acceptance/cases.md)。

## 6. 文档索引

| 文档 | 用途 |
| --- | --- |
| [host-integration.md](./host-integration.md) | 宿主接入：请求、登录态、权限三处封装，环境变量，后端要配合的点 |
| [host-menu.md](./host-menu.md) | 宿主后端菜单怎么入库、菜单徽标怎么接 |
| [PLAN.md](./PLAN.md) | 路由清单（每个页面的规范路径和深链参数） |
| [parity/README.md](./parity/README.md) | 逐页功能对照清单总表：菜单 → 页面 → 路由 → 源端与转写入口 → 弹窗与交互 → 验证状态 |
| [parity/](./parity/) | 分批的逐功能点对照（每批一份，含已知偏差和未验证项） |
| [acceptance/cases.md](./acceptance/cases.md) | 可重复执行的验收用例 |
| [audit/unported-audit.md](./audit/unported-audit.md) | 源端文件逐个核对：哪些已转写、哪些没有以及原因 |
| [PORTING-GUIDE.md](./PORTING-GUIDE.md) | 转写约定（继续开发时看） |
| [inventory/](./inventory/) | 源端接口契约、鉴权、导航的盘点 |

## 7. 来源与许可

- `apps/web-antdv-next/src/agentteams/` 转写自 [AgentTeams Dashboard](https://github.com/agentteams-group/agentteams-dashboard) v1.4.1（提交 `89abfcb0f778869d71d7c8b037de90cb278f1a98`），原项目采用 Apache License 2.0；许可证副本和改动说明见该目录下的 `LICENSE`、`NOTICE`。
- 宿主工程是 [yudao-ui-admin-vben](https://github.com/yudaocode/yudao-ui-admin-vben)（提交 `a58e85e5e3de8705b833ef3b29dd689a0e9728b9`），基于 Vue Vben Admin，采用 MIT 许可，见仓库根目录 `LICENSE`。
- 模拟服务里的账号、团队、消息等全部是虚构的样例数据。
