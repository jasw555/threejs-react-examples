import { events, unmountComponentAtNode, type EventManager, type RootStore } from "@react-three/fiber";

export interface ConnectedCanvasTarget { readonly isConnected: boolean }
export interface DetachedCanvasCleanup { stop: () => void; unmount: () => void }
export interface GuardedCanvasEventManager<TTarget> extends EventManager<TTarget> { connect: (target: TTarget | null) => void }

/** onCreated 和 Provider 可能先后尝试连接，此时画布或事件宿主可能已经卸载。 */
export function guardCanvasEvents<TTarget extends ConnectedCanvasTarget>(
  manager: EventManager<TTarget>,
  canvas: ConnectedCanvasTarget,
  cleanup: DetachedCanvasCleanup,
): GuardedCanvasEventManager<TTarget> {
  let cleanupQueued = false;
  let disposed = false;
  const scheduleCleanup = (): void => {
    if (canvas.isConnected || cleanupQueued || disposed) return;
    cleanupQueued = true;
    // 避开 React 当前的 commit，下一微任务再卸载另一个 root。
    queueMicrotask((): void => {
      cleanupQueued = false;
      // 同一轮 DOM 移动可能已将画布接回页面。
      if (canvas.isConnected || disposed) return;
      disposed = true;
      cleanup.stop();
      manager.disconnect?.();
      cleanup.unmount();
    });
  };
  return {
    ...manager,
    connect: (target: TTarget | null): void => {
      if (disposed) return;
      if (!target?.isConnected || !canvas.isConnected) {
        manager.disconnect?.();
        // 只有事件宿主为空时，Provider 还可以改连仍在页面里的 canvas。
        scheduleCleanup();
        return;
      }
      manager.connect?.(target);
    },
  };
}

export function createCanvasEvents(store: RootStore): EventManager<HTMLElement> {
  const canvas = store.getState().gl.domElement;
  return guardCanvasEvents(events(store), canvas, {
    stop: (): void => store.getState().setFrameloop("never"),
    unmount: (): void => unmountComponentAtNode(canvas),
  });
}
