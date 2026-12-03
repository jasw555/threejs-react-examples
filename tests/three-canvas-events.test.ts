import assert from "node:assert/strict";
import { test } from "node:test";
import type { EventManager } from "@react-three/fiber";
import { guardCanvasEvents } from "../src/three/createCanvasEvents.ts";

class CanvasTarget extends EventTarget { isConnected = true }

/** 用原生事件派发检查监听是否真的接上/移除，而不是只检查 connect 被调用的次数。 */
function setup(canvas = new CanvasTarget()): {
  canvas: CanvasTarget;
  guarded: EventManager<CanvasTarget>;
  connect: (target: CanvasTarget | null) => void;
  clicks: () => number;
  cleanupSteps: string[];
} {
  let connected: CanvasTarget | undefined;
  let clicks = 0;
  const cleanupSteps: string[] = [];
  const onClick = (): void => { clicks += 1; };
  const manager: EventManager<CanvasTarget> = {
    enabled: true, priority: 3,
    connect: (target): void => { manager.disconnect?.(); connected = target; target.addEventListener("click", onClick); },
    disconnect: (): void => { connected?.removeEventListener("click", onClick); connected = undefined; },
  };
  const guarded = guardCanvasEvents(manager, canvas, {
    stop: (): void => { cleanupSteps.push("stop"); },
    unmount: (): void => { cleanupSteps.push("unmount"); },
  });
  // Canvas 的运行时 ref 确实可能为空，即使上游 events 类型只声明 HTMLElement。
  const connect = (target: CanvasTarget | null): void => {
    const callback: ((value: CanvasTarget | null) => void) | undefined = guarded.connect;
    callback?.(target);
  };
  return { canvas, guarded, connect, clicks: (): number => clicks, cleanupSteps };
}

test("正常 Canvas 保留事件能力，重新连接及断开会真正移除旧监听", (): void => {
  const fixture = setup();
  const first = new CanvasTarget();
  const second = new CanvasTarget();
  assert.equal(fixture.guarded.priority, 3);
  assert.equal(fixture.guarded.enabled, true);
  fixture.connect(first);
  first.dispatchEvent(new Event("click"));
  assert.equal(fixture.clicks(), 1);
  fixture.connect(second);
  first.dispatchEvent(new Event("click"));
  second.dispatchEvent(new Event("click"));
  assert.equal(fixture.clicks(), 2);
  fixture.guarded.disconnect?.();
  second.dispatchEvent(new Event("click"));
  assert.equal(fixture.clicks(), 2);
  assert.deepEqual(fixture.cleanupSteps, []);
});

test("空 ref 或脱离 DOM 的事件源不会连接，仍在 DOM 的 Canvas 可随后 fallback 连接", async (): Promise<void> => {
  const fixture = setup();
  const removedSource = new CanvasTarget();
  removedSource.isConnected = false;
  assert.doesNotThrow((): void => fixture.connect(null));
  fixture.connect(removedSource);
  removedSource.dispatchEvent(new Event("click"));
  assert.equal(fixture.clicks(), 0);
  fixture.connect(fixture.canvas);
  fixture.canvas.dispatchEvent(new Event("click"));
  assert.equal(fixture.clicks(), 1);
  await Promise.resolve();
  assert.deepEqual(fixture.cleanupSteps, []);
  fixture.guarded.disconnect?.();
});

test("已卸载 Canvas 的迟到初始化在 commit 后停止循环并只卸载一次", async (): Promise<void> => {
  const fixture = setup();
  fixture.connect(fixture.canvas);
  fixture.canvas.isConnected = false;
  fixture.connect(null);
  fixture.connect(fixture.canvas);
  assert.deepEqual(fixture.cleanupSteps, [], "不能在 onCreated 所在 commit 内重入卸载");
  fixture.canvas.dispatchEvent(new Event("click"));
  assert.equal(fixture.clicks(), 0, "旧监听应立即断开");
  await Promise.resolve();
  assert.deepEqual(fixture.cleanupSteps, ["stop", "unmount"]);
  fixture.connect(new CanvasTarget());
  await Promise.resolve();
  assert.deepEqual(fixture.cleanupSteps, ["stop", "unmount"], "Provider fallback 和迟到回调不能重复销毁");
});

test("微任务前重新插入 DOM 不误销毁，下一次真正卸载仍能清理", async (): Promise<void> => {
  const fixture = setup();
  fixture.canvas.isConnected = false;
  fixture.connect(null);
  fixture.canvas.isConnected = true;
  fixture.connect(fixture.canvas);
  await Promise.resolve();
  assert.deepEqual(fixture.cleanupSteps, []);
  fixture.canvas.dispatchEvent(new Event("click"));
  assert.equal(fixture.clicks(), 1);
  fixture.canvas.isConnected = false;
  fixture.connect(fixture.canvas);
  await Promise.resolve();
  assert.deepEqual(fixture.cleanupSteps, ["stop", "unmount"]);
});
