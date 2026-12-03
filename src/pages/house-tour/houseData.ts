/** 公寓采用米制世界坐标：X 向右、Y 向上，平面点只保存 [X, Z]。 */
export type HousePoint = readonly [number, number];

export interface HouseRoom {
  id: string;
  name: string;
  description: string;
  /** 按功能分区的名义面积，未扣除墙厚、家具或门洞。 */
  area: number;
  color: string;
  /** 房间/开放功能区的平面范围，供定位判定和小地图绘制复用。 */
  bounds: Readonly<HouseBounds>;
  /** 可供相机进入的落脚点，必须留出人体和家具之间的间距。 */
  position: HousePoint;
  lookAt: HousePoint;
}

/** 矩形均以中心定位；width 沿 X，depth 沿 Z，供模型与碰撞共用。 */
export interface HouseRect { id: string; x: number; z: number; width: number; depth: number }
export interface HouseWall extends HouseRect { height: number }
export interface HouseBounds { minX: number; maxX: number; minZ: number; maxZ: number }

export const HOUSE_BOUNDS: Readonly<HouseBounds> = { minX: -5, maxX: 5, minZ: -4, maxZ: 4 };
export const HOUSE_START: HousePoint = [0, 2];
export const HOUSE_WALK_RADIUS = 0.22;

export const HOUSE_ROOMS: readonly HouseRoom[] = [
  { id: "living", name: "客厅", description: "开放客厅与餐区相连，可沿沙发和茶几外侧自由行走。", area: 19, color: "#73c9b5", bounds: { minX: -5, maxX: -1.2, minZ: -1, maxZ: 4 }, position: [-2, 3], lookAt: [-3.65, 1.7] },
  { id: "dining", name: "餐厅", description: "位于公寓中心的开放餐厅，向北连接三个独立房间。", area: 12, color: "#e6b77b", bounds: { minX: -1.2, maxX: 1.2, minZ: -1, maxZ: 4 }, position: HOUSE_START, lookAt: [0.1, 0.9] },
  { id: "kitchen", name: "厨房", description: "东侧开放厨房，靠墙布置操作柜，中央保留行走空间。", area: 19, color: "#89b9e3", bounds: { minX: 1.2, maxX: 5, minZ: -1, maxZ: 4 }, position: [2.8, 1.8], lookAt: [4.5, 1] },
  { id: "bedroom", name: "主卧", description: "西北侧独立主卧，从客厅一侧的门进入，床前与两侧可通行。", area: 11.4, color: "#c4a7e7", bounds: { minX: -5, maxX: -1.2, minZ: -4, maxZ: -1 }, position: [-3, -1.55], lookAt: [-3, -2.9] },
  { id: "bathroom", name: "浴室", description: "北侧中央浴室，入口正对餐区；洁具沿北侧布置。", area: 7.2, color: "#83cdd4", bounds: { minX: -1.2, maxX: 1.2, minZ: -4, maxZ: -1 }, position: [0, -2], lookAt: [-0.65, -3.5] },
  { id: "guest", name: "次卧", description: "东北侧独立次卧，从厨房一侧的门进入，床前保留转身空间。", area: 11.4, color: "#dfb28c", bounds: { minX: 1.2, maxX: 5, minZ: -4, maxZ: -1 }, position: [3, -1.55], lookAt: [3.5, -2.9] },
];

const WALL_THICKNESS = 0.12;
const WALL_HEIGHT = 2.8;

/**
 * 四周外墙连续封闭；横向内墙在 X=-3、0、3 各留 1.2 米净宽门洞。
 * 门洞由实际墙段的间隙形成，导航与几何不依赖另外一套“可穿墙”规则。
 */
export const HOUSE_WALLS: readonly HouseWall[] = [
  { id: "outer-west", x: -5, z: 0, width: WALL_THICKNESS, depth: 8, height: WALL_HEIGHT },
  { id: "outer-east", x: 5, z: 0, width: WALL_THICKNESS, depth: 8, height: WALL_HEIGHT },
  { id: "outer-north", x: 0, z: -4, width: 10 + WALL_THICKNESS, depth: WALL_THICKNESS, height: WALL_HEIGHT },
  { id: "outer-south", x: 0, z: 4, width: 10 + WALL_THICKNESS, depth: WALL_THICKNESS, height: WALL_HEIGHT },
  { id: "door-wall-west", x: -4.3, z: -1, width: 1.4, depth: WALL_THICKNESS, height: WALL_HEIGHT },
  { id: "door-wall-middle-west", x: -1.5, z: -1, width: 1.8, depth: WALL_THICKNESS, height: WALL_HEIGHT },
  { id: "door-wall-middle-east", x: 1.5, z: -1, width: 1.8, depth: WALL_THICKNESS, height: WALL_HEIGHT },
  { id: "door-wall-east", x: 4.3, z: -1, width: 1.4, depth: WALL_THICKNESS, height: WALL_HEIGHT },
  { id: "room-divider-west", x: -1.2, z: -2.5, width: WALL_THICKNESS, depth: 3, height: WALL_HEIGHT },
  { id: "room-divider-east", x: 1.2, z: -2.5, width: WALL_THICKNESS, depth: 3, height: WALL_HEIGHT },
];

/** 家具的地面占地与可见模型一致；即使桌面架空，也不允许相机钻进家具。 */
export const HOUSE_OBSTACLES: readonly HouseRect[] = [
  { id: "master-bed", x: -3, z: -2.9, width: 2, depth: 1.7 },
  { id: "bedroom-bed", x: 3.5, z: -2.9, width: 1.8, depth: 1.7 },
  { id: "living-sofa", x: -3.65, z: 1.7, width: 1.5, depth: 2.5 },
  { id: "living-coffee-table", x: -2, z: 1.7, width: 0.7, depth: 1 },
  // 桌面深度为 1 米，碰撞范围覆盖两侧椅子的实际占地，总深度为 1.7 米。
  { id: "dining-table", x: 0.1, z: 0.9, width: 1.5, depth: 1.7 },
  { id: "kitchen-cabinets", x: 4.5, z: 1, width: 0.7, depth: 3.4 },
  { id: "bathroom-fixtures", x: -0.65, z: -3.5, width: 0.8, depth: 0.5 },
];
