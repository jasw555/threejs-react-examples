export interface DataRequest {
  signal: AbortSignal;
  isCurrent: () => boolean;
  finish: () => void;
}

export interface DataRequestGuard {
  begin: () => DataRequest | undefined;
  cancel: () => void;
  dispose: () => void;
}

/**
 * 管理一次在线加载的所有异步阶段，而不只管理 fetch。
 *
 * AbortController 无法撤销已完成的响应，也无法中断 Cesium 的 GeoJSON 解析。
 * 因此每次 await 后都要通过 isCurrent 判断请求是否仍拥有写入场景的资格。
 * 取消立即释放加载锁，用户可以马上重试；旧请求的 finally 不会清掉新请求的锁。
 */
export function createDataRequestGuard(isActive: () => boolean): DataRequestGuard {
  let pending: AbortController | undefined;
  let disposed = false;
  const cancel = (): void => {
    pending?.abort();
    pending = undefined;
  };
  return {
    begin: (): DataRequest | undefined => {
      if (disposed || !isActive() || pending) return undefined;
      const controller = new AbortController();
      pending = controller;
      return {
        signal: controller.signal,
        isCurrent: (): boolean => !disposed && isActive() && pending === controller && !controller.signal.aborted,
        finish: (): void => { if (pending === controller) pending = undefined; },
      };
    },
    cancel,
    dispose: (): void => { disposed = true; cancel(); },
  };
}
