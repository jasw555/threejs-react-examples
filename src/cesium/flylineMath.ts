import { Cartesian3, Cartographic, EllipsoidGeodesic, Math as CesiumMath } from "cesium";

/** 预留尾光离开终点的时间，循环时不会在终点突然生成另一条尾巴。 */
export const FLYLINE_CYCLE = 1.55;

/**
 * 先沿椭球测地线生成正弦拱形，再用累计三维弧长重采样，令纹理 s 接近真实路程比例。
 * segments 为正整数，返回 segments + 1 个点；输入使用弧度，输入高度不参与航线。
 * 两端固定为椭球上方 6 km，拱高按地表距离的 30% 限制到 150～460 km。
 * 重合地点返回静止路径。测地线依赖 Cesium，接近对跖点的端点不在本演示适用范围内。
 */
export function createFlylineRoute(start: Cartographic, end: Cartographic, segments = 256): Cartesian3[] {
  if (!Number.isSafeInteger(segments) || segments < 1) throw new RangeError("飞线分段数必须为正整数。");
  const geodesic = new EllipsoidGeodesic(start, end);
  if (geodesic.surfaceDistance === 0) {
    return Array.from({ length: segments + 1 }, (): Cartesian3 => Cartesian3.fromRadians(start.longitude, start.latitude, 6000));
  }
  const height = CesiumMath.clamp(geodesic.surfaceDistance * 0.3, 150_000, 460_000);
  const dense: Cartesian3[] = [];
  const cumulative: number[] = [0];
  const denseSegments = segments * 4;
  for (let index = 0; index <= denseSegments; index += 1) {
    const progress = index / denseSegments;
    const location = geodesic.interpolateUsingFraction(progress);
    dense.push(Cartesian3.fromRadians(location.longitude, location.latitude, 6000 + Math.sin(progress * Math.PI) * height));
    if (index > 0) cumulative.push(cumulative[index - 1] + Cartesian3.distance(dense[index - 1], dense[index]));
  }
  const length = cumulative[denseSegments];
  let cursor = 1;
  return Array.from({ length: segments + 1 }, (_: unknown, index: number): Cartesian3 => {
    const target = length * index / segments;
    while (cursor < denseSegments && cumulative[cursor] < target) cursor += 1;
    const section = cumulative[cursor] - cumulative[cursor - 1];
    return Cartesian3.lerp(dense[cursor - 1], dense[cursor], section > 0 ? (target - cumulative[cursor - 1]) / section : 0, new Cartesian3());
  });
}

/**
 * 在相邻采样点间线性插值，与 GPU 的 s 插值一致；有限进度被限制到 [0, 1]。
 * 写入并返回 result 以复用对象，单点路径保持静止；空路径不存在可插值的位置。
 */
export function interpolateFlyline(positions: readonly Cartesian3[], progress: number, result: Cartesian3): Cartesian3 {
  if (positions.length === 0 || !Number.isFinite(progress)) throw new RangeError("飞线插值需要至少一个位置和有限进度。");
  if (positions.length === 1) return Cartesian3.clone(positions[0], result);
  const position = CesiumMath.clamp(progress, 0, 1) * (positions.length - 1);
  const index = Math.min(Math.floor(position), positions.length - 2);
  return Cartesian3.lerp(positions[index], positions[index + 1], position - index, result);
}

/** 只对本帧时间增量应用非负速度，调速不会改变历史相位；时间单位为秒。 */
export function advanceFlylineTime(elapsed: number, deltaSeconds: number, speed: number, paused: boolean): number {
  if (![elapsed, deltaSeconds, speed].every(Number.isFinite) || speed < 0) throw new RangeError("飞线时间必须有限，速度不能为负数。");
  // 浏览器后台恢复时限制单帧时间，避免光点突然跨过整段航线。
  return paused ? elapsed : elapsed + CesiumMath.clamp(deltaSeconds, 0, 0.1) * speed;
}

/**
 * duration 为从起点走到终点的秒数，必须为有限正数；phase 使用与进度相同的单位。
 * 先约化时间与相位，再组合到 [0, FLYLINE_CYCLE)，避免巨大时间除以短周期时溢出。
 */
export function flylineProgress(elapsed: number, duration: number, phase: number): number {
  if (![elapsed, duration, phase].every(Number.isFinite) || duration <= 0) throw new RangeError("飞线时间与相位必须有限，行程周期必须为正数。");
  const progress = elapsed % (duration * FLYLINE_CYCLE) / duration + phase % FLYLINE_CYCLE;
  return (progress % FLYLINE_CYCLE + FLYLINE_CYCLE) % FLYLINE_CYCLE;
}
