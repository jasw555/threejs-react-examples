import {
  Cartographic, CustomHeightmapTerrainProvider, EllipsoidGeodesic,
  GeographicTilingScheme, Math as CesiumMath, sampleTerrain,
} from "cesium";

export const TERRAIN_CENTER = { longitude: 111, latitude: 30 };
export const TERRAIN_SAMPLE_LEVEL = 12;
export const PROFILE_START = Cartographic.fromDegrees(110.82, 29.98);
export const PROFILE_END = Cartographic.fromDegrees(111.18, 30.02);

/** 地形可按需生成任意级别的瓦片。固定级别采样与可见瓦片的细化无关。 */
class AvailableHeightmapTerrainProvider extends CustomHeightmapTerrainProvider {
  override getTileDataAvailable(_x: number, _y: number, _level: number): boolean { return true; }
}

/** 三个高斯山峰叠在 80 m 基面上。经纬度和峰宽用度，返回 WGS84 椭球高程（m）。 */
export function syntheticTerrainHeight(longitude: number, latitude: number): number {
  const hill = (x: number, y: number, sx: number, sy: number, height: number): number =>
    height * Math.exp(-(((longitude - x) / sx) ** 2 + ((latitude - y) / sy) ** 2));
  return 80 + hill(111, 30, 0.065, 0.1, 3200)
    + hill(110.89, 30.08, 0.05, 0.065, 1500)
    + hill(111.115, 29.93, 0.045, 0.05, 1200);
}

/** 格网从西北角逐行写入，行向南、列向东。两端都取样，相邻瓦片才能共用边界高程。 */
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

/** 沿 WGS84 测地线等距取样，含两个端点，返回弧度坐标。 */
export function terrainTransect(count = 129): Cartographic[] {
  if (!Number.isSafeInteger(count) || count < 2) throw new RangeError("剖面采样点数必须为至少二的整数。");
  const geodesic = new EllipsoidGeodesic(PROFILE_START, PROFILE_END);
  return Array.from({ length: count }, (_: unknown, index: number): Cartographic =>
    geodesic.interpolateUsingFraction(index / (count - 1)),
  );
}

/** 固定 L12 采样。sampleTerrain 会改写 height，先复制输入坐标。 */
export async function sampleDemoTerrain(provider: CustomHeightmapTerrainProvider, positions: readonly Cartographic[]): Promise<Cartographic[]> {
  const result = await sampleTerrain(provider, TERRAIN_SAMPLE_LEVEL, positions.map((position: Cartographic): Cartographic => Cartographic.clone(position)), true);
  if (result.some((position: Cartographic): boolean => !Number.isFinite(position.height))) throw new Error("合成 DEM 高程采样不完整。");
  return result;
}

export interface SightlineResult {
  /** 首个被遮挡的内部采样点索引，全部通过时为 null。 */
  firstBlocked: number | null;
  /** 内部采样点上视线与地形的最小高差（m）。 */
  minimumClearance: number;
}

/** 跳过定义视线的两端，只有内部点净空低于 −tolerance 才算遮挡。窄于采样间隔的地形可能漏检。 */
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
