import { test } from "node:test";
import assert from "node:assert/strict";
import { HOUSE_BOUNDS, HOUSE_OBSTACLES, HOUSE_ROOMS, HOUSE_START, HOUSE_WALK_RADIUS, HOUSE_WALLS } from "../src/pages/house-tour/houseData.ts";
import type { HousePoint, HouseRect } from "../src/pages/house-tour/houseData.ts";
import { findWalkPath, getRoomAt, isWalkable } from "../src/pages/house-tour/navigation.ts";

/** 独立用点到真实矩形的欧氏距离验证身体净空，不复用生产代码的膨胀矩形算法。 */
function distanceToRectangle(point: HousePoint, rect: HouseRect): number {
  const dx = Math.max(Math.abs(point[0] - rect.x) - rect.width / 2, 0);
  const dz = Math.max(Math.abs(point[1] - rect.z) - rect.depth / 2, 0);
  return Math.hypot(dx, dz);
}

function assertClearPoint(point: HousePoint): void {
  assert.ok(point.every(Number.isFinite));
  assert.ok(point[0] > HOUSE_BOUNDS.minX && point[0] < HOUSE_BOUNDS.maxX);
  assert.ok(point[1] > HOUSE_BOUNDS.minZ && point[1] < HOUSE_BOUNDS.maxZ);
  for (const rect of [...HOUSE_WALLS, ...HOUSE_OBSTACLES]) {
    assert.ok(distanceToRectangle(point, rect) >= HOUSE_WALK_RADIUS - 1e-8, `${point.join(",")} 没有给 ${rect.id} 留出人体半径`);
  }
}

/** 将平滑后的长线段按 1 厘米抽样，独立检验整段移动，防止只验证网格折点。 */
function assertClearPath(path: readonly HousePoint[]): void {
  assert.ok(path.length > 0);
  for (let index = 0; index < path.length; index += 1) {
    const current = path[index];
    assertClearPoint(current);
    if (index === 0) continue;
    const previous = path[index - 1];
    const steps = Math.ceil(Math.hypot(current[0] - previous[0], current[1] - previous[1]) / 0.01);
    for (let step = 0; step <= steps; step += 1) {
      const ratio = steps === 0 ? 0 : step / steps;
      assertClearPoint([previous[0] + (current[0] - previous[0]) * ratio, previous[1] + (current[1] - previous[1]) * ratio]);
    }
  }
}

test("户型为 80 平方米、六个分区与指定家具占地一致，预设落脚点可安全站立", (): void => {
  assert.equal(HOUSE_ROOMS.length, 6);
  assert.equal(new Set(HOUSE_ROOMS.map((room) => room.id)).size, 6);
  assert.ok(Math.abs(HOUSE_ROOMS.reduce((area, room) => area + room.area, 0) - 80) < 1e-8);
  assert.deepEqual(HOUSE_START, [0, 2]);
  assert.equal(HOUSE_WALK_RADIUS, 0.22);
  assert.equal(HOUSE_OBSTACLES.length, 7);
  const diningFootprint = HOUSE_OBSTACLES.find((obstacle) => obstacle.id === "dining-table");
  assert.ok(diningFootprint);
  assert.equal(diningFootprint.depth, 1.7, "桌面与两侧椅子共用完整占地，不能只检测桌面");
  assert.equal(isWalkable([0.1, 1.7]), false, "椅子区域不能成为点击落脚点");
  for (const room of HOUSE_ROOMS) {
    assertClearPoint(room.position);
    assert.equal(isWalkable(room.position), true);
    assert.equal(getRoomAt(room.position)?.id, room.id);
    assert.ok(Math.abs((room.bounds.maxX - room.bounds.minX) * (room.bounds.maxZ - room.bounds.minZ) - room.area) < 1e-8);
  }
});

test("越界、非有限坐标、墙内和家具上的点击不可寻路，人体半径阻止擦边", (): void => {
  const invalidPoints: HousePoint[] = [[6, 0], [0, -5], [Number.NaN, 0], [0, Number.POSITIVE_INFINITY], [-1.2, -2], [2, -1], [4.9, 0]];
  for (const obstacle of HOUSE_OBSTACLES) invalidPoints.push([obstacle.x, obstacle.z]);
  for (const point of invalidPoints) {
    assert.equal(isWalkable(point), false);
    assert.equal(findWalkPath(HOUSE_START, point), null);
    assert.equal(findWalkPath(point, HOUSE_START), null);
    assert.equal(getRoomAt(point), undefined);
  }
  // 茶几右侧：距真实足迹 0.1 米虽然不在家具中，身体仍会与它重叠。
  assert.equal(isWalkable([-1.55, 1.7]), false);
  assert.equal(isWalkable([-1.4, 1.7]), true);
});

test("六个房间的所有有向组合互达，路径起止保持点击精度且沿途避开家具和墙", (): void => {
  for (const from of HOUSE_ROOMS) for (const to of HOUSE_ROOMS) {
    const path = findWalkPath(from.position, to.position);
    assert.ok(path, `${from.name} 无法到达 ${to.name}`);
    assert.deepEqual(path[0], from.position);
    assert.deepEqual(path[path.length - 1], to.position);
    assertClearPath(path);
  }
});

test("北侧房间之间必须经南侧和真实门洞，不穿隔墙，平滑路径仍遵守门宽", (): void => {
  const path = findWalkPath([-3, -1.55], [3, -1.55]);
  assert.ok(path);
  assert.ok(path.some((point) => point[1] > -1 + HOUSE_WALK_RADIUS));
  const crossings: number[] = [];
  for (let index = 1; index < path.length; index += 1) {
    const from = path[index - 1];
    const to = path[index];
    if ((from[1] + 1) * (to[1] + 1) > 0 || from[1] === to[1]) continue;
    const ratio = (-1 - from[1]) / (to[1] - from[1]);
    const x = from[0] + (to[0] - from[0]) * ratio;
    crossings.push(x);
    assert.ok([-3, 0, 3].some((center) => Math.abs(x - center) < 0.6 - HOUSE_WALK_RADIUS + 1e-8), `穿墙位置 x=${x}`);
  }
  assert.ok(crossings.some((x) => Math.abs(x + 3) < 0.38));
  assert.ok(crossings.some((x) => Math.abs(x - 3) < 0.38));
  assertClearPath(path);
});

test("同点返回单点路径，无障碍直线保留原始落点；结果确定且不修改输入", (): void => {
  const from: HousePoint = [0.023, 2.127];
  const to: HousePoint = [0.379, 3.113];
  assert.deepEqual(findWalkPath(from, from), [[0.023, 2.127]]);
  assert.deepEqual(findWalkPath(from, to), [from, to]);
  const aroundTable = findWalkPath(HOUSE_START, [0, -0.35]);
  assert.ok(aroundTable);
  assert.ok(aroundTable.length > 2, "跨过餐桌的直线必须绕行");
  assertClearPath(aroundTable);
  assert.deepEqual(findWalkPath(HOUSE_START, [0, -0.35]), aroundTable);
  assert.deepEqual(from, [0.023, 2.127]);
  assert.deepEqual(to, [0.379, 3.113]);
});
