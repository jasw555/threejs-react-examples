import { Cartesian3, Ellipsoid, Math as CesiumMath } from "cesium";

export interface OrbitState {
  /** WGS84 地固坐标中的卫星位置，单位 m。 */
  position: Cartesian3;
  /** 沿椭球法线投影得到的地面位置，单位 m。 */
  ground: Cartesian3;
  /** 不计地球自转的惯性系圆轨道周期，单位 s。 */
  period: number;
}

/**
 * 55° 倾角的简化圆轨道，不是 TLE/SGP4 预报；seconds 是相对演示起点的秒数，可为负。
 * altitude 为相对 WGS84 赤道半径的非负标称高度，并非沿椭球各纬度严格等高。
 * 用 T = 2π√(r³/μ) 求周期，μ = 3.986004418e14 m³/s²；绕 Z 轴减去匀速地球自转角，
 * 将惯性系轨道变换到地固坐标。先将时间约化到各自周期，避免巨大时间导致角度计算溢出。
 */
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
