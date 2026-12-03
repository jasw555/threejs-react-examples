import { Cartesian3, Matrix4, Transforms } from "cesium";

export interface CoordinateResult {
  origin: Cartesian3;
  world: Cartesian3;
  roundTrip: Cartesian3;
  transform: Matrix4;
}

/**
 * 将局部东、北、上（ENU）的米偏移变换到地心地固坐标（ECEF），再反算检验精度。
 * longitude / latitude 输入为度；原点固定在 WGS84 椭球面，offset 的 x/y/z 分别为东/北/上。
 * ENU 是原点处的切平面，大范围水平位移并不意味着沿地表保持同一高程。
 */
export function convertLocalOffset(longitude: number, latitude: number, offset: Cartesian3): CoordinateResult {
  const origin = Cartesian3.fromDegrees(longitude, latitude, 0);
  const transform = Transforms.eastNorthUpToFixedFrame(origin);
  const world = Matrix4.multiplyByPoint(transform, offset, new Cartesian3());
  // ENU 矩阵只有正交旋转和平移，可以使用刚体变换逆矩阵，避免通用矩阵求逆的额外开销。
  const inverse = Matrix4.inverseTransformation(transform, new Matrix4());
  const roundTrip = Matrix4.multiplyByPoint(inverse, world, new Cartesian3());
  return { origin, world, roundTrip, transform };
}
