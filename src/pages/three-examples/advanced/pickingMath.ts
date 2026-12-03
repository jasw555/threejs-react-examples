/** R3F 命中网格时仍会派发拖动后的 click；先排除镜头拖动，再接受合法实例编号。 */
export function pickedInstance(delta: number, instanceId: number | undefined, count: number): number | null {
  if (!Number.isFinite(delta) || delta < 0 || delta > 3) return null;
  return instanceId !== undefined && Number.isInteger(instanceId) && instanceId >= 0 && instanceId < count ? instanceId : null;
}
