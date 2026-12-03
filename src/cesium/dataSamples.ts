export interface SamplePoint {
  id: string;
  longitude: number;
  latitude: number;
  value: number;
}

export interface ThematicCell {
  id: string;
  west: number;
  south: number;
  score: number;
}

/**
 * 确定性的合成点位，只表达空间分布与模拟指标，重复进入示例不会随机改变数据。
 * 非聚合模式用无理数步进覆盖矩形；聚合模式在六个中心附近按 sqrt(u) 均匀取圆盘面积。
 * 上限对应界面的 30000 点，避免误传数据造成主线程构建过量实体。
 */
export function createSamplePoints(count: number, clustered: boolean): SamplePoint[] {
  if (!Number.isInteger(count) || count < 1 || count > 30_000) throw new RangeError("点数应为 1–30000 的整数");
  return Array.from({ length: count }, (_: unknown, index: number): SamplePoint => {
    const u = ((index + 1) * 0.61803398875) % 1;
    const v = ((index + 1) * 0.75487766625) % 1;
    const group = index % 6;
    const angle = index * 2.3999632297;
    const radius = 0.065 * Math.sqrt(u);
    return {
      id: `sample-${index}`,
      longitude: clustered ? 113.9 + (group % 3) * 0.22 + Math.cos(angle) * radius : 109 + u * 6,
      latitude: clustered ? 30.4 + Math.floor(group / 3) * 0.22 + Math.sin(angle) * radius : 27 + v * 5,
      value: Math.round(100 * Math.exp(-((u - 0.65) ** 2 + (v - 0.45) ** 2) / 0.16)),
    };
  });
}

/** 构造 6×5 个网格分区及固定 score，以便对比阈值调整前后的分类结果。 */
export function createThematicCells(): ThematicCell[] {
  return Array.from({ length: 30 }, (_: unknown, index: number): ThematicCell => ({
    id: `region-${index + 1}`, west: 110 + (index % 6) * 0.65, south: 28 + Math.floor(index / 6) * 0.55,
    score: 10 + ((index * 29 + 17) % 91),
  }));
}

/** 低于一半阈值为低值，达到阈值为高值，其余为中值。 */
export function classifySampleValue(value: number, threshold: number): 0 | 1 | 2 {
  return value >= threshold ? 2 : value < threshold / 2 ? 0 : 1;
}

/** GeoJSON 属性来自未知输入；缺失、非数值或非有限数均跳过，不伪装成有效的 0 分。 */
export function readSampleScore(properties: unknown): number | undefined {
  if (typeof properties !== "object" || properties === null || !("score" in properties)) return undefined;
  return typeof properties.score === "number" && Number.isFinite(properties.score) ? properties.score : undefined;
}

export const CZML_START = "2026-01-01T00:00:00Z";
export const CZML_STOP = "2026-01-01T00:02:00Z";

interface CzmlDocument {
  id: "document";
  name: string;
  version: "1.0";
  clock: { interval: string; currentTime: string; multiplier: number; range: "LOOP_STOP"; step: "SYSTEM_CLOCK_MULTIPLIER" };
}

interface CzmlVehicle {
  id: string;
  name: string;
  availability: string;
  position: { epoch: string; cartographicDegrees: number[]; interpolationAlgorithm: "LINEAR"; interpolationDegree: number };
  point: { pixelSize: number; color: { rgba: number[] }; outlineColor: { rgba: number[] }; outlineWidth: number };
  path: { material: { solidColor: { color: { rgba: number[] } } }; width: number; leadTime: number; trailTime: number; resolution: number };
}

/**
 * 内存 CZML 文件包含文档时钟和三条点位轨迹，所有运动数据为合成。
 * cartographicDegrees 按 [相对 epoch 的秒数, 经度, 纬度, 米高程] 交错存储。
 * 首尾各提供一帧，使 120 秒 LOOP_STOP 回放边界连续；轨迹使用分段线性插值。
 */
export function createCzmlSample(): (CzmlDocument | CzmlVehicle)[] {
  const interval = `${CZML_START}/${CZML_STOP}`;
  const colors = [[71, 225, 213, 255], [255, 172, 75, 255], [166, 136, 255, 255]];
  const vehicles = colors.map((rgba: number[], vehicle: number): CzmlVehicle => {
    const samples: number[] = [];
    for (let index = 0; index <= 8; index += 1) {
      const angle = index / 8 * Math.PI * 2 + vehicle * 0.6;
      samples.push(index * 15, 114.2 + Math.cos(angle) * (0.28 + vehicle * 0.09), 30.55 + Math.sin(angle) * 0.23, 10_000 + vehicle * 6000);
    }
    return {
      id: `vehicle-${vehicle}`, name: `合成巡检轨迹 ${vehicle + 1}`, availability: interval,
      position: { epoch: CZML_START, cartographicDegrees: samples, interpolationAlgorithm: "LINEAR", interpolationDegree: 1 },
      point: { pixelSize: 12, color: { rgba }, outlineColor: { rgba: [255, 255, 255, 255] }, outlineWidth: 2 },
      path: { material: { solidColor: { color: { rgba } } }, width: 3, leadTime: 0, trailTime: 120, resolution: 1 },
    };
  });
  return [{ id: "document", name: "合成 CZML 巡检数据", version: "1.0", clock: {
    interval, currentTime: CZML_START, multiplier: 1, range: "LOOP_STOP", step: "SYSTEM_CLOCK_MULTIPLIER",
  } }, ...vehicles];
}
