import { Cartesian3, Cartographic, EllipsoidGeodesic, Math as CesiumMath } from "cesium";

/** 光点到站后留一段空档，让尾迹也离开终点。 */
export const FLYLINE_CYCLE = 1.55;

/** 沿测地线起拱，再按三维弧长重采样，让尾迹匀速移动。端点高 6 km，选线时避开接近对跖的两点。 */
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

/** 沿重采样路径插值，与尾光的纹理坐标 s 同步。 */
export function interpolateFlyline(positions: readonly Cartesian3[], progress: number, result: Cartesian3): Cartesian3 {
  if (positions.length === 0 || !Number.isFinite(progress)) throw new RangeError("飞线插值需要至少一个位置和有限进度。");
  if (positions.length === 1) return Cartesian3.clone(positions[0], result);
  const position = CesiumMath.clamp(progress, 0, 1) * (positions.length - 1);
  const index = Math.min(Math.floor(position), positions.length - 2);
  return Cartesian3.lerp(positions[index], positions[index + 1], position - index, result);
}

/** 速度只作用于本帧的时间增量（秒），调速时光点保持当前位置。 */
export function advanceFlylineTime(elapsed: number, deltaSeconds: number, speed: number, paused: boolean): number {
  if (![elapsed, deltaSeconds, speed].every(Number.isFinite) || speed < 0) throw new RangeError("飞线时间必须有限，速度不能为负数。");
  // 从后台恢复时限制单帧步长。
  return paused ? elapsed : elapsed + CesiumMath.clamp(deltaSeconds, 0, 0.1) * speed;
}

/** duration 是单程秒数。时间和相位先取模，长时间播放仍可在同一周期内计算。 */
export function flylineProgress(elapsed: number, duration: number, phase: number): number {
  if (![elapsed, duration, phase].every(Number.isFinite) || duration <= 0) throw new RangeError("飞线时间与相位必须有限，行程周期必须为正数。");
  const progress = elapsed % (duration * FLYLINE_CYCLE) / duration + phase % FLYLINE_CYCLE;
  return (progress % FLYLINE_CYCLE + FLYLINE_CYCLE) % FLYLINE_CYCLE;
}
