export interface GalaxyData { positions: Float32Array; colors: Float32Array }

/** 固定种子生成星系；数据仅在粒子数量改变时重建，逐帧只旋转整个点集。 */
export function createGalaxyData(count: number, seed: number = 73): GalaxyData {
  if (!Number.isInteger(count) || count < 1 || count > 50_000) throw new RangeError("粒子数量必须是 1～50000 的整数。");
  if (!Number.isFinite(seed)) throw new RangeError("粒子种子必须是有限数值。");
  let state = seed >>> 0;
  // 32 位线性同余生成器使截图和测试可复现；返回 [0,1) 后映射到四条螺旋臂。
  const random = (): number => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  for (let index = 0; index < count; index += 1) {
    // 半径幂分布提高中心密度；方位 = 所属旋臂 + 随半径递增的旋转角，再加入小幅散布。
    const radius = Math.pow(random(), 0.65) * 5;
    const angle = index % 4 / 4 * Math.PI * 2 + radius * 0.95;
    const scatter = (random() - 0.5) * (0.25 + radius * 0.22);
    positions[index * 3] = Math.cos(angle) * radius + scatter;
    positions[index * 3 + 1] = (random() - 0.5) * 0.3 * (1 - radius / 6);
    positions[index * 3 + 2] = Math.sin(angle) * radius + (random() - 0.5) * (0.25 + radius * 0.22);
    const mix = radius / 5;
    // 每个顶点附带线性 RGB 颜色，中心偏暖、外缘偏蓝，交给 vertexColors 在 GPU 插值。
    colors[index * 3] = 1 - mix * 0.74;
    colors[index * 3 + 1] = 0.63 + mix * 0.17;
    colors[index * 3 + 2] = 0.36 + mix * 0.64;
  }
  return { positions, colors };
}
