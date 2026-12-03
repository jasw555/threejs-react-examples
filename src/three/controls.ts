import { MathUtils } from "three";

export interface IResettableControls {
  reset: () => void;
}

export function resetControls(
  controls: IResettableControls | null,
): void {
  controls?.reset();
}

/** 将水平旋转弧度换算为 0～359° 的整数方位角。 */
export function normalizeAzimuthalHeading(azimuthalAngle: number): number {
  const degrees = MathUtils.radToDeg(azimuthalAngle);
  return Math.round(((degrees % 360) + 360) % 360) % 360;
}
