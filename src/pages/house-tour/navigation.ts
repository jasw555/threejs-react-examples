import { HOUSE_BOUNDS, HOUSE_OBSTACLES, HOUSE_ROOMS, HOUSE_WALK_RADIUS, HOUSE_WALLS } from "./houseData.ts";
import type { HousePoint, HouseRect, HouseRoom } from "./houseData.ts";

interface CollisionRect { minX: number; maxX: number; minZ: number; maxZ: number }

const GRID_SIZE = 0.2;
const EPSILON = 1e-9;
const GRID_COLUMNS = Math.round((HOUSE_BOUNDS.maxX - HOUSE_BOUNDS.minX) / GRID_SIZE) + 1;
const GRID_ROWS = Math.round((HOUSE_BOUNDS.maxZ - HOUSE_BOUNDS.minZ) / GRID_SIZE) + 1;

/**
 * 将墙体和家具按人体半径外扩，把“有宽度的人”转换成中心点寻路。
 * 矩形角点采用保守的方形外扩，因此不会为了贴角抄近路而让身体穿进家具。
 */
const COLLISIONS: readonly CollisionRect[] = [...HOUSE_WALLS, ...HOUSE_OBSTACLES].map((rect: HouseRect): CollisionRect => ({
  minX: rect.x - rect.width / 2 - HOUSE_WALK_RADIUS,
  maxX: rect.x + rect.width / 2 + HOUSE_WALK_RADIUS,
  minZ: rect.z - rect.depth / 2 - HOUSE_WALK_RADIUS,
  maxZ: rect.z + rect.depth / 2 + HOUSE_WALK_RADIUS,
}));

export function isWalkable(point: HousePoint): boolean {
  const [x, z] = point;
  if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
  if (x < HOUSE_BOUNDS.minX || x > HOUSE_BOUNDS.maxX || z < HOUSE_BOUNDS.minZ || z > HOUSE_BOUNDS.maxZ) return false;
  return COLLISIONS.every((rect: CollisionRect): boolean => x < rect.minX - EPSILON || x > rect.maxX + EPSILON || z < rect.minZ - EPSILON || z > rect.maxZ + EPSILON);
}

function distance(from: HousePoint, to: HousePoint): number { return Math.hypot(to[0] - from[0], to[1] - from[1]); }

/**
 * Slab 线段检测：分别求线段进入/离开矩形 X、Z 范围的参数区间。
 * 两区间在 [0,1] 内相交就表示整段运动会撞到障碍；不靠离散采样猜测安全。
 */
function crossesRectangle(from: HousePoint, to: HousePoint, rect: CollisionRect): boolean {
  let enter = 0;
  let exit = 1;
  const axes: readonly (readonly [number, number, number, number])[] = [
    [from[0], to[0] - from[0], rect.minX, rect.maxX],
    [from[1], to[1] - from[1], rect.minZ, rect.maxZ],
  ];
  for (const [origin, direction, minimum, maximum] of axes) {
    if (Math.abs(direction) < EPSILON) {
      if (origin < minimum - EPSILON || origin > maximum + EPSILON) return false;
    } else {
      const first = (minimum - origin) / direction;
      const second = (maximum - origin) / direction;
      enter = Math.max(enter, Math.min(first, second));
      exit = Math.min(exit, Math.max(first, second));
      if (enter > exit + EPSILON) return false;
    }
  }
  return true;
}

function canWalkStraight(from: HousePoint, to: HousePoint): boolean {
  return isWalkable(from) && isWalkable(to) && !COLLISIONS.some((rect: CollisionRect): boolean => crossesRectangle(from, to, rect));
}

function gridPoint(index: number): HousePoint {
  return [HOUSE_BOUNDS.minX + index % GRID_COLUMNS * GRID_SIZE, HOUSE_BOUNDS.minZ + Math.floor(index / GRID_COLUMNS) * GRID_SIZE];
}

// 户型固定，网格通行状态只计算一次。点击和相机逐帧移动都不重新创建网格。
const GRID_POINTS: readonly HousePoint[] = Array.from({ length: GRID_COLUMNS * GRID_ROWS }, (_, index: number): HousePoint => gridPoint(index));
const WALKABLE_GRID = GRID_POINTS.map((point: HousePoint): boolean => isWalkable(point));

/** 起止点击保留原始坐标，只通过可见的最近网格点接入图，不能直接四舍五入到墙后。 */
function nearestGridPoint(point: HousePoint): number {
  let nearest = -1;
  let nearestDistance = Number.POSITIVE_INFINITY;
  for (let index = 0; index < GRID_POINTS.length; index += 1) {
    if (!WALKABLE_GRID[index]) continue;
    const candidateDistance = distance(point, GRID_POINTS[index]);
    if (candidateDistance < nearestDistance && canWalkStraight(point, GRID_POINTS[index])) {
      nearest = index;
      nearestDistance = candidateDistance;
    }
  }
  return nearest;
}

/** 从当前折点尝试直接走向最远的后续点，每次删点前都检查完整线段。 */
function smoothPath(path: readonly HousePoint[]): HousePoint[] {
  const result: HousePoint[] = [path[0]];
  let current = 0;
  while (current < path.length - 1) {
    let next = path.length - 1;
    while (next > current + 1 && !canWalkStraight(path[current], path[next])) next -= 1;
    if (distance(result[result.length - 1], path[next]) > EPSILON) result.push(path[next]);
    current = next;
  }
  return result;
}

/**
 * 0.2 米八邻域 A*。斜向步长为 √2 倍，启发式采用欧氏距离；每条斜边仍做碰撞检测。
 * 成功路径包含真实起止点；同点返回单点数组，非法目标或不可达时返回 null。
 */
export function findWalkPath(from: HousePoint, to: HousePoint): HousePoint[] | null {
  if (!isWalkable(from) || !isWalkable(to)) return null;
  if (distance(from, to) <= EPSILON) return [[from[0], from[1]]];
  if (canWalkStraight(from, to)) return [[from[0], from[1]], [to[0], to[1]]];
  const start = nearestGridPoint(from);
  const goal = nearestGridPoint(to);
  if (start < 0 || goal < 0) return null;
  const open = new Set<number>([start]);
  const previous = new Int32Array(GRID_POINTS.length).fill(-1);
  const costs = new Float64Array(GRID_POINTS.length).fill(Number.POSITIVE_INFINITY);
  const estimates = new Float64Array(GRID_POINTS.length).fill(Number.POSITIVE_INFINITY);
  const closed = new Uint8Array(GRID_POINTS.length);
  costs[start] = 0;
  estimates[start] = distance(GRID_POINTS[start], GRID_POINTS[goal]);
  while (open.size > 0) {
    // 公寓仅 51×41 个节点，直接扫描前沿即可，避免为小场景维护额外堆结构。
    let current = -1;
    let bestEstimate = Number.POSITIVE_INFINITY;
    for (const candidate of open) if (estimates[candidate] < bestEstimate) { current = candidate; bestEstimate = estimates[candidate]; }
    if (current === goal) {
      const path: HousePoint[] = [[to[0], to[1]]];
      for (let index = goal; index !== -1; index = previous[index]) path.push(GRID_POINTS[index]);
      path.push([from[0], from[1]]);
      return smoothPath(path.reverse());
    }
    open.delete(current);
    closed[current] = 1;
    const column = current % GRID_COLUMNS;
    const row = Math.floor(current / GRID_COLUMNS);
    for (let rowOffset = -1; rowOffset <= 1; rowOffset += 1) for (let columnOffset = -1; columnOffset <= 1; columnOffset += 1) {
      if (rowOffset === 0 && columnOffset === 0) continue;
      const nextColumn = column + columnOffset;
      const nextRow = row + rowOffset;
      if (nextColumn < 0 || nextColumn >= GRID_COLUMNS || nextRow < 0 || nextRow >= GRID_ROWS) continue;
      const next = nextRow * GRID_COLUMNS + nextColumn;
      if (!WALKABLE_GRID[next] || closed[next] || !canWalkStraight(GRID_POINTS[current], GRID_POINTS[next])) continue;
      const nextCost = costs[current] + distance(GRID_POINTS[current], GRID_POINTS[next]);
      if (nextCost >= costs[next]) continue;
      previous[next] = current;
      costs[next] = nextCost;
      estimates[next] = nextCost + distance(GRID_POINTS[next], GRID_POINTS[goal]);
      open.add(next);
    }
  }
  return null;
}

/** 南侧是开放功能区，以 X=-1.2/1.2 作为房间名称分界；墙体和家具内不归为可站立位置。 */
export function getRoomAt(point: HousePoint): HouseRoom | undefined {
  if (!isWalkable(point)) return undefined;
  const [x, z] = point;
  // 采用左闭右开区间，使开放区边界不会同时属于两个房间；外墙边界已被通行检查排除。
  return HOUSE_ROOMS.find(({ bounds }: HouseRoom): boolean => x >= bounds.minX && x < bounds.maxX && z >= bounds.minZ && z < bounds.maxZ);
}
