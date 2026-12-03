import { JulianDate } from "cesium";
import type { Clock } from "cesium";

/**
 * 在接入带文档时钟的数据源前保存完整时钟状态，返回退出示例时调用的恢复函数。
 * JulianDate 可被原地修改，必须 clone，不能只保存对象引用。
 * 最后恢复 clockStep：Cesium 的 SYSTEM_CLOCK setter 会主动恢复当前系统时间、1 倍速和播放。
 */
export function preserveDataClock(clock: Clock): () => void {
  const startTime = JulianDate.clone(clock.startTime);
  const stopTime = JulianDate.clone(clock.stopTime);
  const currentTime = JulianDate.clone(clock.currentTime);
  const { clockRange, clockStep, multiplier, shouldAnimate } = clock;
  return (): void => {
    clock.startTime = JulianDate.clone(startTime);
    clock.stopTime = JulianDate.clone(stopTime);
    clock.currentTime = JulianDate.clone(currentTime);
    clock.clockRange = clockRange;
    clock.multiplier = multiplier;
    clock.shouldAnimate = shouldAnimate;
    clock.clockStep = clockStep;
  };
}
