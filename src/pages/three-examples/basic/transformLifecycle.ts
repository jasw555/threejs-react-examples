/** 原生指针捕获所需的最小接口，也便于不用浏览器验证取消交互的行为。 */
export interface TransformPointerSurface extends EventTarget {
  hasPointerCapture: (pointerId: number) => boolean;
  releasePointerCapture: (pointerId: number) => void;
}

export interface CancellableTransformControl {
  dragging: boolean;
  pointerUp: (pointer: null) => void;
}

/**
 * Three.js 原生 TransformControls 仅在 pointerup 中结束拖拽，取消指针或窗口失焦时
 * 不会自动复位 dragging。这里补齐退出路径，并通过公开 pointerUp 触发 dragging-changed，
 * 让订阅它的 OrbitControls 恢复相机控制，而不是直接改某个私有字段。
 */
export function bindTransformCancellation(
  control: CancellableTransformControl,
  surface: TransformPointerSurface,
  lifecycle: EventTarget,
  resetMoveListeners: () => void,
): () => void {
  let activePointer: number | null = null;
  const pointerId = (event: Event): number | null => "pointerId" in event && typeof event.pointerId === "number" ? event.pointerId : null;
  const begin = (event: Event): void => {
    // 原生控制器即使没命中手柄也会临时添加 pointermove，记录每次指针操作才能完整清理。
    // 不依赖监听器先后顺序，公开 reconnect 后原生监听器可能排在本监听器之后。
    if (activePointer === null) activePointer = pointerId(event);
  };
  const finish = (): void => {
    const id = activePointer;
    activePointer = null;
    if (id === null && !control.dragging) return;
    // null 是公开 API 支持的无指针结束方式，不伪造 PointerEvent 或读取内部监听函数。
    control.pointerUp(null);
    // 原生拖拽还会临时注册 pointermove；公开 disconnect/connect 可清除它并恢复悬停监听。
    resetMoveListeners();
    // 先清状态再释放 capture，避免同步或稍后派发的 lostpointercapture 重复结束交互。
    if (id !== null && surface.hasPointerCapture(id)) surface.releasePointerCapture(id);
  };
  const finishPointer = (event: Event): void => {
    if (event.type === "pointerup" && "button" in event && event.button !== 0) return;
    if (activePointer !== null && pointerId(event) === activePointer) finish();
  };
  const complete = (event: Event): void => {
    // 正常 canvas pointerup 已由原生控制器处理，无需重新连接；非左键抬起不能清掉仍在拖动的左键。
    const releasedLeftButton = !("button" in event) || event.button === 0;
    if (releasedLeftButton && pointerId(event) === activePointer) activePointer = null;
  };
  surface.addEventListener("pointerdown", begin);
  surface.addEventListener("pointerup", complete);
  surface.addEventListener("pointercancel", finishPointer);
  surface.addEventListener("lostpointercapture", finishPointer);
  lifecycle.addEventListener("pointerup", finishPointer);
  lifecycle.addEventListener("pointercancel", finishPointer);
  lifecycle.addEventListener("blur", finish);
  return (): void => {
    surface.removeEventListener("pointerdown", begin);
    surface.removeEventListener("pointerup", complete);
    surface.removeEventListener("pointercancel", finishPointer);
    surface.removeEventListener("lostpointercapture", finishPointer);
    lifecycle.removeEventListener("pointerup", finishPointer);
    lifecycle.removeEventListener("pointercancel", finishPointer);
    lifecycle.removeEventListener("blur", finish);
    finish();
  };
}
