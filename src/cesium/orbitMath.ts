import { Cartesian3, Ellipsoid, Math as CesiumMath } from "cesium";

export interface OrbitState {
  /** WGS84 地固坐标（m）。 */
  position: Cartesian3;
  /** 椭球面上的投影坐标（m）。 */
  ground: Cartesian3;
  /** 惯性系圆轨道周期（s）。 */
  period: number;
}

/** 55° 倾角的理想圆轨道，高度相对 WGS84 赤道半径。将轨道角和地球自转角分别按周期折算，再转到地固坐标。 */
export function demoOrbitState(seconds: number, altitude = 700_000): OrbitState {
  if (!Number.isFinite(seconds) || !Number.isFinite(altitude) || altitude < 0) throw new RangeError("轨道时间必须有限，标称高度必须为有限非负数。");
  const radius = Ellipsoid.WGS84.maximumRadius + altitude;
  const period = CesiumMath.TWO_PI * Math.sqrt(radius / 3.986004418e14) * radius;
  if (!Number.isFinite(period)) throw new RangeError("标称高度超出可计算的圆轨道范围。");
  const anomaly = 0.66 + (seconds % period) / period * CesiumMath.TWO_PI;
  const inclination = CesiumMath.toRadians(55);
  const earthRotationPeriod = CesiumMath.TWO_PI / 7.292115e-5;
  const ascendingNode = CesiumMath.toRadians(88) - (seconds % earthRotationPeriod) * 7.292115e-5;
  const x = radius * Math.cos(anomaly);
  const y = radius * Math.sin(anomaly) * Math.cos(inclination);
  const z = radius * Math.sin(anomaly) * Math.sin(inclination);
  const position = new Cartesian3(x * Math.cos(ascendingNode) - y * Math.sin(ascendingNode), x * Math.sin(ascendingNode) + y * Math.cos(ascendingNode), z);
  const ground = Ellipsoid.WGS84.scaleToGeodeticSurface(position);
  if (!ground) throw new Error("演示轨道的地面投影无效。");
  return { position, ground, period };
}
