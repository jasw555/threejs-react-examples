import { MathUtils } from "three";

/** 所有页面都可以使用的最小控制器重置接口。 */
export interface IResettableControls {
  /** 恢复控制器保存的相机位置、目标点和旋转状态。 */
  reset: () => void;
}

/**
 * 安全调用 OrbitControls.reset。
 * 控制器通过 ref 挂载前可能为 null，因此把空值判断集中到公共工具中。
 *
 * @param controls 当前页面的控制器实例；尚未挂载时传 null。
 */
export function resetControls(
  controls: IResettableControls | null,
): void {
  controls?.reset();
}

/**
 * 把 OrbitControls 的水平旋转弧度转换成 0～359 度的界面读数。
 * 负角度会先加回 360，避免向左旋转时出现负数方位。
 *
 * @param azimuthalAngle OrbitControls.getAzimuthalAngle 返回的弧度值。
 * @returns 规范化后的整数角度，范围是 0～359。
 */
export function normalizeAzimuthalHeading(azimuthalAngle: number): number {
  const degrees = MathUtils.radToDeg(azimuthalAngle);
  return Math.round(((degrees % 360) + 360) % 360) % 360;
}
