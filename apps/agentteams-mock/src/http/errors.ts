/**
 * 路由或引擎里 `throw new HttpError(status, body)`，由管线统一转成响应。
 * 用于「深层函数发现契约错误」的场景（例如 Matrix 引擎发现房间不存在）；
 * 普通的分支判断直接 `return json(c, …, status)` 即可。
 */
export class HttpError extends Error {
  readonly body: unknown;
  readonly status: number;

  constructor(status: number, body: unknown) {
    super(`HTTP ${status}`);
    this.name = 'HttpError';
    this.status = status;
    this.body = body;
  }
}

/** Matrix 标准错误体。 */
export function matrixError(
  status: number,
  errcode: string,
  error: string,
  extra: Record<string, unknown> = {},
): HttpError {
  return new HttpError(status, { errcode, error, ...extra });
}
