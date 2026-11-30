import type { MockContext } from '../context';
import type { MockApp } from '../types';

import { registerMatrixProvisioning } from '../matrix/provision';
import { register as registerAuth } from './auth';
import { register as registerDashboard } from './dashboard';
import { register as registerHigress } from './higress';
import { register as registerMatrix } from './matrix';
import { register as registerMockControl } from './mock-control';
import { register as registerPlatform } from './platform/index';
import { register as registerResources } from './resources/index';
import { register as registerSelfUpdate } from './self-update';
import { register as registerSystem } from './system';

/**
 * 汇总全部路由。顺序只影响 `/__mock/routes` 的列出顺序——
 * 同一个「方法 + 路径」不要注册两次（先注册的生效）。
 */
export function registerRoutes(app: MockApp, ctx: MockContext): void {
  registerMockControl(app, ctx);
  registerAuth(ctx);
  registerSystem(ctx);
  registerMatrix(ctx);
  // 资源事件 → Matrix 房间（新建 Worker / Team 建房间，删除时成员离开）。
  registerMatrixProvisioning(ctx);
  registerDashboard(ctx);
  registerHigress(ctx);
  registerSelfUpdate(ctx);
  registerResources(ctx);
  registerPlatform(ctx);
}
