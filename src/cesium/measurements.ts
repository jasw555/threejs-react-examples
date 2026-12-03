import {
  Cartesian3,
  Cartographic,
  Ellipsoid,
  EllipsoidGeodesic,
  Matrix4,
  Transforms,
} from "cesium";

export interface PolygonMeasurement {
  /** 局部 ENU 切平面上的投影面积，单位 m²；不等同于沿地形起伏的表面积。 */
  area: number;
  /** 任意两个顶点之间的最大 WGS84 测地线距离，单位 m，用于提示近似算法的适用范围。 */
  span: number;
}

/** 拒绝地心与非有限坐标，避免将 Cesium 无法投影的点传入后续测地线计算。 */
function surfaceLocation(position: Cartesian3): Cartographic {
  if (![position.x, position.y, position.z].every(Number.isFinite)) {
    throw new RangeError("测量顶点必须包含有限的 WGS84 地心坐标。");
  }
  const location = Cartographic.fromCartesian(position, Ellipsoid.WGS84);
  if (!location) throw new RangeError("地心点没有唯一的椭球表面投影，不能参与测量。");
  return location;
}

/**
 * 累加相邻顶点的 WGS84 测地线距离，返回 m；忽略高度，不自动闭合路径。
 * 空路径或单点的长度为零。Cesium 的 Vincenty 实现不适用于接近对跖点的长距离段。
 */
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

/**
 * 将顶点投影到中心点的局部 ENU 切平面，再用鞋带公式求面积。
 * 仅面向不自交、跨度不超过 100 km 的小范围多边形，不是椭球精确面积。
 * 接受开放或首尾闭合的环；连续重复点不参与中心计算，避免同一边界得到不同面积。
 * 顶点高度保留，但投影后的 up 分量不进入面积公式；调用方应通过 span 判断适用范围。
 */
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

/** 将以 m 表示的测量结果转成读数；达到 1 km 后保留两位小数。 */
export function formatDistance(meters: number): string {
  return meters >= 1000 ? `${(meters / 1000).toFixed(2)} km` : `${meters.toFixed(1)} m`;
}

/** 将以 m² 表示的测量结果转成读数；达到 1 km² 后保留三位小数。 */
export function formatArea(squareMeters: number): string {
  return squareMeters >= 1_000_000
    ? `${(squareMeters / 1_000_000).toFixed(3)} km²`
    : `${squareMeters.toFixed(1)} m²`;
}
