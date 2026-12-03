/** 原创合成城区，使用局部 ENU 米坐标；布局及指标均不代表真实上海数据。 */
export interface CityPoint { x: number; y: number }

export interface CityBuilding {
  id: string;
  name: string;
  x: number;
  y: number;
  width: number;
  depth: number;
  height: number;
  district: string;
  /** 模拟入驻率，单位为百分比。 */
  occupancy: number;
  /** 模拟日用电量，单位为 kWh。 */
  energy: number;
  alert: boolean;
}

export interface CityRoad {
  id: string;
  points: readonly CityPoint[];
  kind: "avenue" | "street" | "bridge";
}

export interface DigitalCityData {
  buildings: CityBuilding[];
  roads: CityRoad[];
}

export const CITY_CENTER = { longitude: 121.507, latitude: 31.237 };
export const CITY_LANDMARK: Readonly<CityPoint> = { x: 440, y: 180 };
export const CITY_RIVER_WIDTH = 180;
export const CITY_RIVER_POINTS: readonly CityPoint[] = [
  { x: -420, y: -1000 }, { x: -350, y: -700 }, { x: -190, y: -380 },
  { x: -20, y: -80 }, { x: 130, y: 240 }, { x: 180, y: 600 }, { x: 100, y: 1000 },
];

const ROAD_COLUMNS = [-1120, -880, -640, -400, -160, 80, 320, 560, 800, 1040];
const ROAD_ROWS = [-900, -660, -420, -180, 60, 300, 540, 780];
const ROAD_CLEARANCE = 18;

/** 32 位确定性随机序列，使同一个种子的建筑布局、告警和指标在刷新后保持一致。 */
function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), state | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

/** ENU 平面内的点到线段最短距离；投影参数限制到端点之间，退化线段按单点处理。 */
function pointSegmentDistance(point: CityPoint, start: CityPoint, end: CityPoint): number {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  const progress = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1,
    ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared,
  ));
  return Math.hypot(point.x - start.x - progress * dx, point.y - start.y - progress * dy);
}

function distanceToRiver(point: CityPoint): number {
  return Math.min(...CITY_RIVER_POINTS.slice(1).map((end: CityPoint, index: number): number =>
    pointSegmentDistance(point, CITY_RIVER_POINTS[index], end),
  ));
}

/** 网格道路在河道缓冲区前截断，桥梁由独立道路连接两岸。 */
function clipRoad(id: string, start: CityPoint, end: CityPoint, kind: CityRoad["kind"]): CityRoad[] {
  const length = Math.hypot(end.x - start.x, end.y - start.y);
  const steps = Math.ceil(length / 8);
  const result: CityRoad[] = [];
  let first: CityPoint | undefined;
  let last: CityPoint | undefined;
  const finish = (): void => {
    if (first && last && Math.hypot(first.x - last.x, first.y - last.y) > 24) {
      result.push({ id: `${id}-${result.length + 1}`, points: [first, last], kind });
    }
    first = undefined;
    last = undefined;
  };
  for (let index = 0; index <= steps; index += 1) {
    const progress = index / steps;
    const point = { x: start.x + (end.x - start.x) * progress, y: start.y + (end.y - start.y) * progress };
    if (distanceToRiver(point) > CITY_RIVER_WIDTH / 2 + 22) {
      first ??= point;
      last = point;
    } else finish();
  }
  finish();
  return result;
}

function createRoads(): CityRoad[] {
  const roads = ROAD_COLUMNS.flatMap((x: number, index: number): CityRoad[] =>
    clipRoad(`north-south-${index + 1}`, { x, y: -940 }, { x, y: 900 }, index % 3 === 1 ? "avenue" : "street"),
  );
  ROAD_ROWS.forEach((y: number, index: number): void => {
    roads.push(...clipRoad(`east-west-${index + 1}`, { x: -1160, y }, { x: 1140, y }, index % 2 === 1 ? "avenue" : "street"));
  });
  for (const side of [-1, 1]) {
    roads.push({
      id: side < 0 ? "west-riverside" : "east-riverside", kind: "avenue",
      points: CITY_RIVER_POINTS.map((point: CityPoint): CityPoint => ({ x: point.x + side * 160, y: point.y * 0.94 })),
    });
  }
  roads.push({ id: "central-river-bridge", kind: "bridge", points: [{ x: -40, y: 300 }, { x: 320, y: 300 }] });
  return roads;
}

function rectangleCorners(building: CityBuilding): CityPoint[] {
  return [
    { x: building.x - building.width / 2, y: building.y - building.depth / 2 },
    { x: building.x + building.width / 2, y: building.y - building.depth / 2 },
    { x: building.x + building.width / 2, y: building.y + building.depth / 2 },
    { x: building.x - building.width / 2, y: building.y + building.depth / 2 },
  ];
}

function segmentsCross(a: CityPoint, b: CityPoint, c: CityPoint, d: CityPoint): boolean {
  const cross = (p: CityPoint, q: CityPoint, r: CityPoint): number => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  return Math.max(a.x, b.x) >= Math.min(c.x, d.x) && Math.max(c.x, d.x) >= Math.min(a.x, b.x)
    && Math.max(a.y, b.y) >= Math.min(c.y, d.y) && Math.max(c.y, d.y) >= Math.min(a.y, b.y)
    && cross(a, b, c) * cross(a, b, d) <= 0 && cross(c, d, a) * cross(c, d, b) <= 0;
}

function rectangleSegmentDistance(building: CityBuilding, start: CityPoint, end: CityPoint): number {
  const contains = (point: CityPoint): boolean => Math.abs(point.x - building.x) <= building.width / 2
    && Math.abs(point.y - building.y) <= building.depth / 2;
  if (contains(start) || contains(end)) return 0;
  const corners = rectangleCorners(building);
  return Math.min(...corners.map((corner: CityPoint, index: number): number => {
    const next = corners[(index + 1) % corners.length];
    if (segmentsCross(corner, next, start, end)) return 0;
    return Math.min(pointSegmentDistance(corner, start, end), pointSegmentDistance(next, start, end),
      pointSegmentDistance(start, corner, next), pointSegmentDistance(end, corner, next));
  }));
}

function isBuildable(building: CityBuilding, roads: readonly CityRoad[]): boolean {
  const dx = Math.max(0, Math.abs(building.x - CITY_LANDMARK.x) - building.width / 2);
  const dy = Math.max(0, Math.abs(building.y - CITY_LANDMARK.y) - building.depth / 2);
  if (Math.hypot(dx, dy) < 90) return false;
  if (CITY_RIVER_POINTS.slice(1).some((end: CityPoint, index: number): boolean =>
    rectangleSegmentDistance(building, CITY_RIVER_POINTS[index], end) < CITY_RIVER_WIDTH / 2 + 18,
  )) return false;
  return roads.every((road: CityRoad): boolean => road.points.slice(1).every((end: CityPoint, index: number): boolean =>
    rectangleSegmentDistance(building, road.points[index], end) > ROAD_CLEARANCE,
  ));
}

function createBuilding(x: number, y: number, index: number, random: () => number): CityBuilding {
  const distance = Math.hypot(x - CITY_LANDMARK.x, y - CITY_LANDMARK.y);
  const focus = Math.exp(-(distance * distance) / (2 * 480 * 480));
  const width = Math.round(25 + random() * 40);
  const depth = Math.round(25 + random() * 40);
  const height = Math.min(260, Math.round(30 + focus * 190 + random() * 40));
  const occupancy = Math.round(62 + random() * 36);
  const district = x < -240 ? "滨江西岸" : distance < 580 ? "数字金融区" : y > 250 ? "智慧科创区" : "滨水生活区";
  return {
    id: `digital-building-${String(index + 1).padStart(3, "0")}`,
    name: `${district} ${String(index + 1).padStart(3, "0")} 号楼`,
    x, y, width, depth, height, district, occupancy,
    energy: Math.round(width * depth * Math.max(1, Math.floor(height / 4)) * occupancy / 100 * (0.08 + random() * 0.06)),
    alert: false,
  };
}

/** 固定种子产生同一布局；楼体限制在街区内，再精确排除河道、道路和地标广场。 */
export function createDigitalCityData(seed: number = 20260908): DigitalCityData {
  if (!Number.isFinite(seed)) throw new RangeError("城区随机种子必须是有限数值。");
  const random = createRandom(seed);
  const roads = createRoads();
  const candidates: CityBuilding[] = [];
  let index = 0;
  for (const [column, left] of ROAD_COLUMNS.slice(0, -1).entries()) {
    for (const [row, bottom] of ROAD_ROWS.slice(0, -1).entries()) {
      const centerX = (left + ROAD_COLUMNS[column + 1]) / 2;
      const centerY = (bottom + ROAD_ROWS[row + 1]) / 2;
      for (const offsetX of [-55, 55]) for (const offsetY of [-55, 55]) {
        const building = createBuilding(centerX + offsetX + (random() - 0.5) * 18, centerY + offsetY + (random() - 0.5) * 18, index++, random);
        if (isBuildable(building, roads)) candidates.push(building);
      }
    }
  }
  // 按可复现分数均匀选取，避免截断数组造成城区只有一侧有楼。
  const buildings = candidates.map((building: CityBuilding) => ({ building, rank: random() }))
    .sort((a, b): number => a.rank - b.rank).slice(0, 196)
    .map((item): CityBuilding => item.building).sort((a: CityBuilding, b: CityBuilding): number => a.id.localeCompare(b.id));
  [...buildings].sort((a: CityBuilding, b: CityBuilding): number => b.height - a.height).slice(0, 3)
    .forEach((building: CityBuilding): void => { building.alert = true; });
  return { buildings, roads };
}

const cityData = createDigitalCityData();
export const CITY_BUILDINGS: readonly CityBuilding[] = cityData.buildings;
export const CITY_ROADS: readonly CityRoad[] = cityData.roads;
