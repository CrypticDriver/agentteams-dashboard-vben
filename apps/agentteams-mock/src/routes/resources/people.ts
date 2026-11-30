import type { MockContext } from '../../context';

import { registerHumanFiles } from './people/human-files';
import { registerHumans } from './people/humans';
import { registerManagers } from './people/managers';

/**
 * B4c：humans 与 managers（盘点 03 §7、§8）。
 *
 * 本文件是该任务的唯一入口（`../index.ts` 已接好）；路由按域拆在 `./people/` 下：
 *   - `humans.ts`       Human CRUD（§7.1）
 *   - `human-files.ts`  文件区 / 回收站 / 配额 / 同步（§7.2、§7.3）
 *   - `managers.ts`     Managers（§8）
 * 端点表、种子与开关见 docs/b4c-people.md。
 */
export function register(ctx: MockContext): void {
  registerHumans(ctx);
  registerHumanFiles(ctx);
  registerManagers(ctx);
}
