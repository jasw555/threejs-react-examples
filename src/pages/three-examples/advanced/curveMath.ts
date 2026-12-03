import { CatmullRomCurve3, Vector3 } from "three";

export function createFlightCurve(shape: string): CatmullRomCurve3 {
  // 闭合 centripetal Catmull-Rom 在不均匀控制点间较少产生尖点；控制点按三维世界坐标给出。
  const points = shape === "eight"
    ? [[-3, 0.6, -2], [0, 1.4, 0], [3, 0.6, 2], [3, 1.2, -2], [0, 0.7, 0], [-3, 1.3, 2]]
    : [[-3, 0.6, 0], [-2, 2, -3], [2, 1.2, -2], [3, 0.7, 2], [0, 1.8, 3]];
  return new CatmullRomCurve3(points.map((point: number[]): Vector3 => new Vector3(point[0], point[1], point[2])), true, "centripetal");
}

/** 以路径弧长换算进度，使速度单位保持为场景单位/秒。 */
export function advanceCurveProgress(progress: number, delta: number, speed: number, length: number): number {
  // getPointAt 使用弧长参数 u；推进距离/总长可保持近似匀速，而直接 getPoint(t) 通常忽快忽慢。
  if (length <= 0 || delta <= 0 || speed <= 0) return progress;
  return (progress + Math.min(delta, 0.1) * speed / length) % 1;
}
