import type { ExampleChart } from "@/cesium/types";
import styles from "./index.module.scss";

export interface ProfileChartProps { chart: ExampleChart }

/**
 * 将地形采样结果投影为 SVG 曲线，图表与三维剖线共用原始高程数据。
 * 剖线为了可见性额外抬高的显示高度不会进入本图；横轴为沿线累计距离。
 * 先排除无效样本，避免单个 NaN 让整条 SVG path 失效；至少两个样本才绘制连线。
 */
export function ProfileChart({ chart }: ProfileChartProps): React.JSX.Element | null {
  const points = chart.points.filter((point): boolean => Number.isFinite(point.x) && Number.isFinite(point.y));
  if (points.length < 2) return null;
  const minimumX = Math.min(...points.map((point): number => point.x));
  const maximumX = Math.max(...points.map((point): number => point.x));
  const minimumY = Math.min(0, ...points.map((point): number => point.y));
  const maximumY = Math.max(...points.map((point): number => point.y));
  // SVG 的 y 轴向下，高程向上，因此用底部坐标减去归一化高度。
  // 固定 viewBox 为坐标轴文字预留边距，CSS 只缩放显示尺寸，不改变采样数据。
  const path = points.map((point, index: number): string => `${index === 0 ? "M" : "L"}${40 + (point.x - minimumX) / Math.max(1, maximumX - minimumX) * 366},${118 - (point.y - minimumY) / Math.max(1, maximumY - minimumY) * 96}`).join(" ");
  return <aside className={styles.profileChart} aria-label={chart.title}>
    <div><strong>{chart.title}</strong><span>{points.length} 个采样点</span></div>
    <svg viewBox="0 0 440 154" role="img" aria-label={`${chart.title}：${chart.xLabel} ${minimumX.toFixed(1)} 至 ${maximumX.toFixed(1)}，${chart.yLabel} ${minimumY.toFixed(0)} 至 ${maximumY.toFixed(0)}`}>
      <path d="M40,20 V118 H406" fill="none" stroke="#537484" strokeWidth="1" />
      <path d={`${path} L406,118 L40,118 Z`} fill="#54dac726" />
      <path d={path} fill="none" stroke="#70e1cf" strokeWidth="2" />
      <g fill="#9ab4c3" fontSize="10"><text x="6" y="27">{maximumY.toFixed(0)}</text><text x="15" y="119">{minimumY.toFixed(0)}</text><text x="40" y="137">{minimumX.toFixed(1)}</text><text x="385" y="137">{maximumX.toFixed(1)}</text><text x="140" y="151">{chart.xLabel}</text><text x="46" y="16">{chart.yLabel}</text></g>
    </svg>
  </aside>;
}
