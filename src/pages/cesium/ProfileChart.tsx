import type { ExampleChart } from "@/cesium/types";
import styles from "./index.module.scss";

export interface ProfileChartProps { chart: ExampleChart }

/** 曲线使用地形采样高程，三维剖线另有显示偏移。 */
export function ProfileChart({ chart }: ProfileChartProps): React.JSX.Element | null {
  const points = chart.points.filter((point): boolean => Number.isFinite(point.x) && Number.isFinite(point.y));
  if (points.length < 2) return null;
  const minimumX = Math.min(...points.map((point): number => point.x));
  const maximumX = Math.max(...points.map((point): number => point.x));
  const minimumY = Math.min(0, ...points.map((point): number => point.y));
  const maximumY = Math.max(...points.map((point): number => point.y));
  // SVG 的 y 轴向下，高程从图底向上绘制。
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
