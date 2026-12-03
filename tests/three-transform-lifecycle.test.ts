import assert from "node:assert/strict";
import { test } from "node:test";
import { PerspectiveCamera } from "three";
import { TransformControls } from "three/addons/controls/TransformControls.js";
import { bindTransformCancellation } from "../src/pages/three-examples/basic/transformLifecycle.ts";

class PointerSurface extends EventTarget {
  captures = new Set<number>();
  hasPointerCapture(pointerId: number): boolean { return this.captures.has(pointerId); }
  releasePointerCapture(pointerId: number): void {
    this.captures.delete(pointerId);
    this.dispatchEvent(pointerEvent("lostpointercapture", pointerId));
  }
}

function pointerEvent(type: string, pointerId: number): Event {
  const event = new Event(type);
  Object.defineProperty(event, "pointerId", { value: pointerId });
  return event;
}

test("Three 原生变换控制器在取消、失焦、捕获丢失后结束拖拽并恢复相机", (): void => {
  for (const kind of ["pointercancel", "blur", "lostpointercapture", "outside-up"]) {
    const surface = new PointerSurface();
    const lifecycle = new EventTarget();
    const control = new TransformControls(new PerspectiveCamera());
    let orbitEnabled = true;
    let listenerResets = 0;
    control.addEventListener("dragging-changed", (event): void => { orbitEnabled = event.value !== true; });
    const cleanup = bindTransformCancellation(control, surface, lifecycle, (): void => { listenerResets += 1; });
    control.axis = "X";
    control.dragging = true;
    surface.captures.add(7);
    surface.dispatchEvent(pointerEvent("pointerdown", 7));
    assert.equal(orbitEnabled, false);
    // 无关的第二根指针不能取消第一根指针的手柄操作。
    surface.dispatchEvent(pointerEvent("pointercancel", 99));
    assert.equal(control.dragging, true);
    if (kind === "blur") lifecycle.dispatchEvent(new Event("blur"));
    else if (kind === "outside-up") lifecycle.dispatchEvent(pointerEvent("pointerup", 7));
    else surface.dispatchEvent(pointerEvent(kind, 7));
    assert.equal(control.dragging, false, kind);
    assert.equal(control.axis, null, kind);
    assert.equal(orbitEnabled, true, kind);
    assert.equal(surface.hasPointerCapture(7), false, kind);
    assert.equal(listenerResets, 1, "lostpointercapture 重入不能重复清理");
    cleanup();
    assert.equal(listenerResets, 1);
    control.getHelper().dispose();
  }
});

test("正常抬起不重复重连，卸载中断拖拽且移除监听，支持再次挂载", (): void => {
  const surface = new PointerSurface();
  const lifecycle = new EventTarget();
  const control = new TransformControls(new PerspectiveCamera());
  let listenerResets = 0;
  const bind = (): (() => void) => bindTransformCancellation(control, surface, lifecycle, (): void => { listenerResets += 1; });
  let cleanup = bind();
  control.dragging = true;
  surface.dispatchEvent(pointerEvent("pointerdown", 3));
  control.pointerUp(null);
  surface.dispatchEvent(pointerEvent("pointerup", 3));
  lifecycle.dispatchEvent(pointerEvent("pointerup", 3));
  assert.equal(listenerResets, 0);
  control.dragging = true;
  surface.dispatchEvent(pointerEvent("pointerdown", 3));
  cleanup();
  assert.equal(control.dragging, false);
  assert.equal(listenerResets, 1);
  control.dragging = true;
  lifecycle.dispatchEvent(new Event("blur"));
  assert.equal(control.dragging, true, "卸载后的窗口事件不得调用旧控制器");
  cleanup = bind();
  lifecycle.dispatchEvent(new Event("blur"));
  assert.equal(control.dragging, false);
  assert.equal(listenerResets, 2);
  cleanup();
  control.getHelper().dispose();
});
