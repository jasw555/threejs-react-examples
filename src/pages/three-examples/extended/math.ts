/** 相邻骨骼线性混合，端点也保持合法索引与单位权重。 */
export function skinInfluence(height: number, segments = 4): { indices: number[]; weights: number[] } {
  // 最顶端仍用最后一段的两根骨骼（权重 0、1），避免产生不存在的 segments+1 索引。
  const position = Math.min(segments, Math.max(0, height));
  const lower = Math.min(segments - 1, Math.floor(position));
  const blend = position - lower;
  return { indices: [lower, lower + 1, 0, 0], weights: [1 - blend, blend, 0, 0] };
}

export function groundCoordinate(value: number, snap: boolean): number {
  // 先以半米为步长四舍五入，再限制到中心范围 ±4，保证宽 0.9 的盒体不会越出 10 米地面。
  return Math.max(-4, Math.min(4, snap ? Math.round(value * 2) / 2 : value));
}

/**
 * 旋转只累计启用期间的帧增量，暂停时保留当前朝向；调速只影响之后的增量。
 * 长帧最多推进 0.1 秒，避免后台恢复后跳角；按一周取模限制长时间运行的数值规模。
 */
export function advanceRotation(angle: number, delta: number, speed: number, enabled: boolean): number {
  if (!enabled || delta <= 0) return angle;
  const turn = Math.PI * 2;
  return ((angle + Math.min(delta, 0.1) * speed) % turn + turn) % turn;
}
