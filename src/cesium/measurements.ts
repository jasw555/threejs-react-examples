import {
  Cartesian3,
  Cartographic,
  Ellipsoid,
  EllipsoidGeodesic,
  Matrix4,
  Transforms,
} from "cesium";

export interface PolygonMeasurement {
  /** 局部 ENU 切平面的投影面积（m²）。 */
  area: number;
  /** 相距最远的两个顶点之间的椭球距离（m）。 */
  span: number;
}

function surfaceLocation(position: Cartesian3): Cartographic {
  if (![position.x, position.y, position.z].every(Number.isFinite)) {
    throw new RangeError("测量顶点必须包含有限的 WGS84 地心坐标。");
  }
  const location = Cartographic.fromCartesian(position, Ellipsoid.WGS84);
  if (!location) throw new RangeError("地心点没有唯一的椭球表面投影，不能参与测量。");
  return location;
}

/** 累加相邻顶点间的 WGS84 椭球距离（m），忽略高度。接近对跖点时，Vincenty 算法可能不收敛。 */
export function measureSurfaceDistance(positions: readonly Cartesian3[]): number {
  const locations = positions.map(surfaceLocation);
  return locations.reduce((total: number, location: Cartographic, index: number): number => {
    if (index === 0) return total;
    const previous = locations[index - 1];
    if (previous.longitude === location.longitude && previous.latitude === location.latitude) return total;
    const segment = new EllipsoidGeodesic(
      previous,
      location,
      Ellipsoid.WGS84,
    );
    return total + segment.surfaceDistance;
  }, 0);
}

/** 取顶点中心的 ENU 平面，用鞋带公式估算简单多边形的投影面积。用 span 判断是否超出建议的 100 km 跨度。 */
export function measureLocalPolygon(positions: readonly Cartesian3[]): PolygonMeasurement {
  positions.forEach((position: Cartesian3): void => { surfaceLocation(position); });
  const vertices = positions.filter((position: Cartesian3, index: number): boolean => index === 0 || !Cartesian3.equals(position, positions[index - 1]));
  if (vertices.length > 1 && Cartesian3.equals(vertices[0], vertices[vertices.length - 1])) vertices.pop();
  if (vertices.length < 3) return { area: 0, span: 0 };
  const center = vertices.reduce(
    (sum: Cartesian3, position: Cartesian3): Cartesian3 => Cartesian3.add(sum, position, sum),
    new Cartesian3(),
  );
  Cartesian3.divideByScalar(center, vertices.length, center);
  if (Cartesian3.magnitude(center) < 1) return { area: Number.NaN, span: Number.POSITIVE_INFINITY };
  const transform = Matrix4.inverseTransformation(
    Transforms.eastNorthUpToFixedFrame(center, Ellipsoid.WGS84),
    new Matrix4(),
  );
  const projected = vertices.map((position: Cartesian3): Cartesian3 =>
    Matrix4.multiplyByPoint(transform, position, new Cartesian3()),
  );
  let twiceArea = 0;
  let span = 0;
  for (let index = 0; index < projected.length; index += 1) {
    const current = projected[index];
    const next = projected[(index + 1) % projected.length];
    twiceArea += current.x * next.y - next.x * current.y;
    for (let other = index + 1; other < vertices.length; other += 1) {
      span = Math.max(span, measureSurfaceDistance([vertices[index], vertices[other]]));
    }
  }
  return { area: Math.abs(twiceArea) / 2, span };
}

export function formatDistance(meters: number): string {
  return meters >= 1000 ? `${(meters / 1000).toFixed(2)} km` : `${meters.toFixed(1)} m`;
}

export function formatArea(squareMeters: number): string {
  return squareMeters >= 1_000_000
    ? `${(squareMeters / 1_000_000).toFixed(3)} km²`
    : `${squareMeters.toFixed(1)} m²`;
}
