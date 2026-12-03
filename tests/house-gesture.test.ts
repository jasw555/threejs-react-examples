import assert from "node:assert/strict";
import test from "node:test";
import { createFloorClickGuard } from "../src/pages/house-tour/floorGesture.ts";

const down = { pointerId: 1, clientX: 100, clientY: 80, button: 0, isPrimary: true };

test("正常点击允许轻微抖动，且 pointerup 后的结果只能消费一次", (): void => {
  const guard = createFloorClickGuard();
  guard.begin(down);
  assert.equal(guard.consumeClick(0), false, "尚未松开不能导航");
  guard.begin(down);
  guard.move({ ...down, clientX: 101 });
  guard.end({ ...down, clientX: 102 });
  assert.equal(guard.consumeClick(2), true);
  assert.equal(guard.consumeClick(2), false);
});

test("拖动视角再回到起点，起止 delta 为零也不能触发地面导航", (): void => {
  const guard = createFloorClickGuard();
  guard.begin(down);
  guard.move({ ...down, clientX: 160, clientY: 140 });
  guard.move(down);
  guard.end(down);
  assert.equal(guard.consumeClick(0), false);
  // 新一次正常点击不继承旧手势的距离。
  guard.begin(down);
  guard.end(down);
  assert.equal(guard.consumeClick(0), true);
});

test("取消、失焦和多指操作作废本次点击，其他指针松开不能冒充当前指针", (): void => {
  const guard = createFloorClickGuard();
  guard.begin(down);
  guard.cancel();
  guard.end(down);
  assert.equal(guard.consumeClick(0), false);
  guard.begin(down);
  guard.end({ ...down, pointerId: 2 });
  assert.equal(guard.consumeClick(0), false);
  guard.begin(down);
  guard.begin({ ...down, pointerId: 2, isPrimary: false });
  guard.end(down);
  assert.equal(guard.consumeClick(0), false);
});

test("松开位置和 R3F 距离都参与判断，非法距离或非左键不能导航", (): void => {
  const guard = createFloorClickGuard();
  guard.begin(down);
  guard.end({ ...down, clientX: 110 });
  assert.equal(guard.consumeClick(0), false);
  for (const delta of [4, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
    guard.begin(down); guard.end(down);
    assert.equal(guard.consumeClick(delta), false);
  }
  guard.begin({ ...down, button: 2 }); guard.end(down);
  assert.equal(guard.consumeClick(0), false);
});
