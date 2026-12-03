import { events, unmountComponentAtNode, type EventManager, type RootStore } from "@react-three/fiber";

/** 只依赖 DOM 的连接状态，测试可用真实 EventTarget 验证监听行为，无需创建 WebGL。 */
export interface ConnectedCanvasTarget { readonly isConnected: boolean }
export interface DetachedCanvasCleanup { stop: () => void; unmount: () => void }
export interface GuardedCanvasEventManager<TTarget> extends EventManager<TTarget> { connect: (target: TTarget | null) => void }

/**
 * 保护 Canvas 异步初始化与页面卸载之间的竞态，同时保留默认事件管理器的拾取、捕获和计算。
 * Canvas 的 onCreated 可能收到已清空的 div ref，Provider 随后还可能尝试连接旧 canvas；
 * 两次连接都需检查，不能只在某一页的 onCreated 中判断一次。
 */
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
    // onCreated 位于 React commit 中，直接卸载另一个 root 会造成提交重入；延至微任务执行。
    queueMicrotask((): void => {
      cleanupQueued = false;
      // StrictMode 或同一轮 DOM 移动可能已经重新接回节点，此时不能误停仍在使用的画布。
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
        // 目标为空但 canvas 仍在页面上：保留未连接状态，让 Provider 使用 canvas fallback。
        // 只有真正失去 DOM 宿主的 canvas 才停止循环、销毁 root，而不是仅吞掉连接异常。
        scheduleCleanup();
        return;
      }
      manager.connect?.(target);
    },
  };
}

/** 所有 Canvas 共用的公开 events 工厂；不读取或修改 R3F 私有 root/事件字段。 */
export function createCanvasEvents(store: RootStore): EventManager<HTMLElement> {
  const canvas = store.getState().gl.domElement;
  return guardCanvasEvents(events(store), canvas, {
    stop: (): void => store.getState().setFrameloop("never"),
    // 使用框架卸载入口，触发组件 effect 清理、事件断开和其延迟的 WebGL/场景资源释放。
    unmount: (): void => unmountComponentAtNode(canvas),
  });
}
