import {
  Cartographic, CustomHeightmapTerrainProvider, EllipsoidGeodesic,
  GeographicTilingScheme, Math as CesiumMath, sampleTerrain,
} from "cesium";

export const TERRAIN_CENTER = { longitude: 111, latitude: 30 };
export const TERRAIN_SAMPLE_LEVEL = 12;
export const PROFILE_START = Cartographic.fromDegrees(110.82, 29.98);
export const PROFILE_END = Cartographic.fromDegrees(111.18, 30.02);

/**
 * 所有合法瓦片都可本地生成，允许渲染器直接细化，无需逐级等待父瓦片确认。
 * 这只声明渲染请求的瓦片可用；没有提供 TileAvailability，采样仍使用明确的固定级别。
 */
class AvailableHeightmapTerrainProvider extends CustomHeightmapTerrainProvider {
  override getTileDataAvailable(_x: number, _y: number, _level: number): boolean { return true; }
}

/**
 * 用三个椭圆高斯山峰叠加到 80 m 基面；经纬度参数采用度，结果为椭球高程 m。
 * sx、sy 是经纬方向的角宽，非米制坡宽。函数与瓦片级别无关，保证相邻瓦片边界连续。
 * 这是可复现的合成 DEM，不代表该位置的真实地形。
 */
export function syntheticTerrainHeight(longitude: number, latitude: number): number {
  const hill = (x: number, y: number, sx: number, sy: number, height: number): number =>
    height * Math.exp(-(((longitude - x) / sx) ** 2 + ((latitude - y) / sy) ** 2));
  return 80 + hill(111, 30, 0.065, 0.1, 3200)
    + hill(110.89, 30.08, 0.05, 0.065, 1500)
    + hill(111.115, 29.93, 0.045, 0.05, 1200);
}

/**
 * 创建独立的离线地形提供器。65×65 高度格从北向南、从西向东排列，符合 Cesium 行优先约定。
 * 两侧都包含边界采样点，因此间隔除以 size - 1；相邻瓦片在公共边界得到相同高程。
 * 不缓存原始格网：渲染器自行管理瓦片与网格生命周期，固定级别分析另行采样。
 */
export function createDemoTerrain(): CustomHeightmapTerrainProvider {
  const tilingScheme = new GeographicTilingScheme();
  const size = 65;
  return new AvailableHeightmapTerrainProvider({
    width: size, height: size, tilingScheme,
    callback: (x: number, y: number, level: number): Float32Array => {
      const bounds = tilingScheme.tileXYToRectangle(x, y, level);
      const data = new Float32Array(size * size);
      for (let row = 0; row < size; row += 1) {
        for (let column = 0; column < size; column += 1) {
          data[row * size + column] = syntheticTerrainHeight(
            CesiumMath.toDegrees(bounds.west + (bounds.east - bounds.west) * column / (size - 1)),
            CesiumMath.toDegrees(bounds.north - (bounds.north - bounds.south) * row / (size - 1)),
          );
        }
      }
      return data;
    },
  });
}

/** 在固定剖线的 WGS84 测地线上等距离取点，包含两端；返回的经纬度使用弧度。 */
export function terrainTransect(count = 129): Cartographic[] {
  if (!Number.isSafeInteger(count) || count < 2) throw new RangeError("剖面采样点数必须为至少二的整数。");
  const geodesic = new EllipsoidGeodesic(PROFILE_START, PROFILE_END);
  return Array.from({ length: count }, (_: unknown, index: number): Cartographic =>
    geodesic.interpolateUsingFraction(index / (count - 1)),
  );
}

/**
 * 实际走 L12 TerrainProvider 瓦片插值流程，不依赖当前视角细分程度或 availability。
 * 克隆每个输入坐标，因为 Cesium sampleTerrain 会原地写入 height；高度缺失时直接报错。
 */
export async function sampleDemoTerrain(provider: CustomHeightmapTerrainProvider, positions: readonly Cartographic[]): Promise<Cartographic[]> {
  const result = await sampleTerrain(provider, TERRAIN_SAMPLE_LEVEL, positions.map((position: Cartographic): Cartographic => Cartographic.clone(position)), true);
  if (result.some((position: Cartographic): boolean => !Number.isFinite(position.height))) throw new Error("合成 DEM 高程采样不完整。");
  return result;
}

export interface SightlineResult {
  /** 首个被挡的内部采样索引；null 表示采样点中没有超过容差的遮挡。 */
  firstBlocked: number | null;
  /** 内部采样的最小净空，单位 m；即视线高程减去地形高程，不扣除容差。 */
  minimumClearance: number;
}

/**
 * 比较同一组平面位置上的视线与地形椭球高程，数组长度必须一致且至少包含两个端点和一个内部点。
 * 首尾点用于定义视线，不纳入遮挡与最小净空统计，但也必须有效；负净空严格小于 -tolerance 才判遮挡。
 * 默认 2 m 非负容差缓和插值误差，不能弥补采样间漏检的窄障碍，也不包含建筑遮挡。
 */
export function assessSightline(rayHeights: readonly number[], terrainHeights: readonly number[], tolerance = 2): SightlineResult {
  if (rayHeights.length !== terrainHeights.length || rayHeights.length < 3) throw new Error("通视分析需要数量一致且至少三个高程采样。");
  if (!Number.isFinite(tolerance) || tolerance < 0) throw new RangeError("通视分析容差必须为有限非负数。");
  if (!rayHeights.every(Number.isFinite) || !terrainHeights.every(Number.isFinite)) throw new RangeError("通视采样高程必须为有限值，包含首尾端点。");
  let firstBlocked: number | null = null;
  let minimumClearance = Number.POSITIVE_INFINITY;
  for (let index = 1; index < rayHeights.length - 1; index += 1) {
    const clearance = rayHeights[index] - terrainHeights[index];
    if (!Number.isFinite(clearance)) throw new Error("通视采样高程必须为有限值。");
    minimumClearance = Math.min(minimumClearance, clearance);
    if (clearance < -tolerance && firstBlocked === null) firstBlocked = index;
  }
  return { firstBlocked, minimumClearance };
}
