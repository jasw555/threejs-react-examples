/** 只保留命中判定需要的指针数据，测试无需创建浏览器 PointerEvent。 */
interface PointerPosition { pointerId: number; clientX: number; clientY: number }
interface PointerStart extends PointerPosition { button: number; isPrimary: boolean }
interface Gesture extends PointerPosition { maxDistance: number; released: boolean }

export interface FloorClickGuard {
  begin: (event: PointerStart) => void;
  move: (event: PointerPosition) => void;
  end: (event: PointerPosition) => void;
  cancel: () => void;
  consumeClick: (delta: number) => boolean;
}

/**
 * 判断一次完整手势是否为地面点击。
 * R3F 的 delta 只比较按下/松开的坐标：绕一圈回到起点的拖动也可能得到 0。
 * 因此额外记录整个手势离起点的最远距离；一旦超过阈值，本次手势永远视为拖动。
 * pointerup 后保留结果，供随后到来的 click 消费；取消、失焦、多指操作则立即作废。
 */
export function createFloorClickGuard(): FloorClickGuard {
  let gesture: Gesture | null = null;
  const move = (event: PointerPosition): void => {
    if (!gesture || gesture.released || gesture.pointerId !== event.pointerId) return;
    gesture.maxDistance = Math.max(gesture.maxDistance, Math.hypot(event.clientX - gesture.clientX, event.clientY - gesture.clientY));
  };
  return {
    begin(event: PointerStart): void {
      gesture = event.button === 0 && event.isPrimary
        ? { pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, maxDistance: 0, released: false }
        : null;
    },
    move,
    end(event: PointerPosition): void {
      move(event);
      if (gesture?.pointerId === event.pointerId) gesture.released = true;
    },
    cancel(): void { gesture = null; },
    consumeClick(delta: number): boolean {
      const allowed = Boolean(gesture?.released && gesture.maxDistance <= 3 && Number.isFinite(delta) && delta >= 0 && delta <= 3);
      gesture = null;
      return allowed;
    },
  };
}
