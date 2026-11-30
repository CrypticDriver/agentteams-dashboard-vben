/**
 * 资源生命周期事件：跨域联动（删 Worker 时清它名下的配置面 / 运行面数据等）用它解耦，
 * 各域不直接改别人的 slice。
 *
 * 监听器在 `register(ctx)` 里登记一次，reset 不清（reset 只换 state）。
 * 回调里重新从 `ctx.state` 取对象，不要闭包住旧对象。
 *
 * Worker 的三个运行期事件都由主表所在的域（entities）发出：
 * - `worker.phase-changed`：主表的 `phase` 变了（wake / sleep / 延迟迁移落地 / 重启 / 换镜像）。
 *   只想知道「现在在不在运行」的域不用订阅，直接读 `resource-lookup` 的 `phase`。
 * - `worker.restarted`：Worker 进程重新起来并进入运行态（唤醒落地、换镜像落地、两条重启路由）。
 *   「重启后才生效」的配置（member-config 的 pendingRestart）据此清空。
 * - `worker.runtime-changed`：`PUT /workers/:name` 换了 runtime。
 * 直接 `PATCH /__mock/state/resources` 改主表不发事件。
 *
 * `*.deleted` 发出时主表里的行已经没了，所以订阅方事后查不到的字段（房间 ID）随事件带出。
 */
export interface ResourceEventMap {
  'human.deleted': { name: string };
  'manager.deleted': { name: string };
  'team.created': { name: string };
  'team.deleted': {
    leaderDMRoomID?: string;
    name: string;
    teamRoomID?: string;
  };
  'worker.created': { name: string; runtime: string };
  'worker.deleted': { name: string; roomID?: string };
  'worker.phase-changed': { name: string; phase: string; previous: string };
  'worker.restarted': { name: string };
  'worker.runtime-changed': { name: string; previous: string; runtime: string };
}

export type ResourceEventName = keyof ResourceEventMap;

type Listener<K extends ResourceEventName> = (
  payload: ResourceEventMap[K],
) => void;

export class ResourceEvents {
  private readonly listeners = new Map<
    ResourceEventName,
    ((payload: never) => void)[]
  >();

  emit<K extends ResourceEventName>(
    name: K,
    payload: ResourceEventMap[K],
  ): void {
    const list = this.listeners.get(name) ?? [];
    for (const listener of list) (listener as Listener<K>)(payload);
  }

  on<K extends ResourceEventName>(name: K, listener: Listener<K>): void {
    const list = this.listeners.get(name) ?? [];
    list.push(listener as (payload: never) => void);
    this.listeners.set(name, list);
  }
}
