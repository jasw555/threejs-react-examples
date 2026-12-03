import type { ReactNode } from "react";
import { getThreeExample } from "@/three/examples";
import styles from "./index.module.scss";

export interface ExampleLayoutProps {
  id: string;
  controls: ReactNode;
  children: ReactNode;
  status?: string;
  onReset: () => void;
}

export function ExampleLayout({ id, controls, children, status, onReset }: ExampleLayoutProps): React.JSX.Element {
  // 展示名称与介绍始终读取同一目录元数据，防止左侧导航和页面标题各维护一份。
  // 场景、说明层、控制面板分别由 CSS 管理 pointer-events，面板外拖拽仍到达画布。
  const example = getThreeExample(id);
  return <section className={styles.container} aria-label={`Three.js ${example?.name ?? id}示例`}>
    <div className={styles.scene}>{children}</div>
    <div className={styles.overlay}>
      <header className={styles.heading}>
        <p className={styles.eyebrow}>THREE.JS / {example?.category}</p>
        <h1>{example?.name}</h1>
        <p className={styles.description}>{example?.description}</p>
        <div className={styles.tags}>{example?.tags.map((tag: string) => <span key={tag}>{tag}</span>)}</div>
      </header>
      <aside className={styles.panel} aria-label="示例控制面板">
        <div className={styles.panelTitle}><h2>交互控制</h2><button type="button" onClick={onReset}>重置示例</button></div>
        <div className={styles.controls}>{controls}</div>
        {/* 仅播报有业务含义的状态变化；逐帧位置应先在场景侧节流再传入这里。 */}
        <p className={styles.status} role="status">{status ?? "拖动旋转 · 滚轮缩放 · 右键平移"}</p>
      </aside>
    </div>
    <footer className={styles.footer}><i /> Three.js <span>·</span> 实时交互 <span>·</span> {example?.name}</footer>
  </section>;
}
