import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import type { Viewer } from "cesium";
import "cesium/Build/Cesium/Widgets/widgets.css";
import { getCesiumExample } from "@/cesium/examples";
import { createViewer } from "@/cesium/viewer";
import { setupExample } from "@/cesium/setupExample";
import type { CesiumExample, ExampleSession } from "@/cesium/types";
import NotFound from "@/pages/errors/NotFound";
import { DigitalCityOverview } from "./DigitalCityOverview";
import { ProfileChart } from "./ProfileChart";
import styles from "./index.module.scss";

export interface CesiumSceneProps { example: CesiumExample; onReset: () => void }

/**
 * React 与 Cesium 的生命周期边界。
 * React 管理说明、表单和加载状态，Viewer 独占画布、事件和 GPU 对象；场景返回的
 * ExampleSession 只暴露动作、滑块、图表和清理函数，避免 UI 依赖具体场景内部实体。
 */
function CesiumScene({ example, onReset }: CesiumSceneProps): React.JSX.Element {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<Viewer | null>(null);
  const [session, setSession] = useState<ExampleSession>({});
  const [values, setValues] = useState<Record<string, number>>({});
  const [message, setMessage] = useState("拖动旋转 · 滚轮缩放 · 中键或 Ctrl + 拖动倾斜");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect((): (() => void) | undefined => {
    if (!containerRef.current) return undefined;
    let active = true;
    let viewer: Viewer | undefined;
    let currentSession: ExampleSession | undefined;
    let removeRenderError: (() => void) | undefined;
    // setupExample 可跨多个 await。离开页面后，旧请求只能清理资源，不能更新新页 UI。
    const report = (text: string): void => { if (active) setMessage(text); };
    const container = containerRef.current;
    const releaseViewer = (): void => {
      removeRenderError?.();
      removeRenderError = undefined;
      viewerRef.current = null;
      // 场景先解除监听 / 恢复 Viewer 状态，再销毁 Viewer。即使场景清理抛错，
      // finally 仍释放 WebGL 上下文；清理函数先取出并清空，避免重复调用。
      const previousSession = currentSession;
      currentSession = undefined;
      try {
        previousSession?.dispose?.();
      } finally {
        if (viewer && !viewer.isDestroyed()) viewer.destroy();
      }
    };
    // 延迟一个微任务再创建 Viewer，让 StrictMode 的首次 effect 清理有机会取消初始化，
    // 避免开发模式在同一个 DOM 容器中无意义地创建两套 WebGL 上下文。
    void Promise.resolve().then(async (): Promise<void> => {
      if (!active) return;
      viewer = createViewer(container, report);
      viewerRef.current = viewer;
      const instance = viewer;
      removeRenderError = viewer.scene.renderError.addEventListener((_scene: unknown, cause: unknown): void => {
        if (active) {
          setLoading(false);
          setError(cause instanceof Error ? cause.message : "WebGL 渲染失败，请检查浏览器硬件加速后重试。");
        }
      });
      const result = await setupExample(example.id, viewer, report);
      // Viewer 可能已在等待模型 / 动态模块期间销毁，此时只释放迟到会话，不再请求渲染。
      if (!active || instance.isDestroyed()) { result.dispose?.(); return; }
      currentSession = result;
      setSession(result);
      setValues(Object.fromEntries((result.sliders ?? []).map((slider) => [slider.id, slider.value])));
      setLoading(false);
      instance.scene.requestRender();
    }).catch((cause: unknown): void => {
      if (active) {
        setError(cause instanceof Error ? cause.message : "无法初始化 Cesium，请确认浏览器支持 WebGL2。");
        setLoading(false);
        releaseViewer();
      }
    });
    return (): void => {
      active = false;
      releaseViewer();
    };
  }, [example.id]);

  /** 控件异常显示在本页；事件处理器中的异常不会被 React 渲染错误边界自动捕获。 */
  const runControl = (update: () => void): void => {
    const viewer = viewerRef.current;
    if (!viewer || viewer.isDestroyed()) return;
    try {
      update();
      // Viewer 默认按需渲染，静态场景更改属性后要显式请求一帧。
      viewer.scene.requestRender();
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : "操作未完成，请重置示例后重试。");
    }
  };
  return (
    <section className={styles.container} aria-label={`Cesium ${example.name}示例`}>
      <div ref={containerRef} className={styles.viewer} aria-label="Cesium 三维地球画布" />
      <div className={styles.overlay}>
        <header className={styles.heading}>
          <p className={styles.eyebrow}>CESIUM / {example.category}</p>
          <h1>{example.name}</h1>
          <p className={styles.description}>{example.description}</p>
          <div className={styles.tags}>{example.tags.map((tag: string) => <span key={tag}>{tag}</span>)}</div>
        </header>
        <aside className={styles.panel} aria-label="示例控制面板">
          <div className={styles.panelTitle}><h2>交互控制</h2><button type="button" onClick={onReset}>重置示例</button></div>
          <div className={styles.actions}>{session.actions?.map((action) => <button key={action.label} type="button" disabled={loading || !!error} onClick={(): void => runControl(action.run)}>{action.label}</button>)}</div>
          {session.sliders?.map((slider) => <label className={styles.field} key={slider.id}>
            <span>{slider.label}<output>{Number((values[slider.id] ?? slider.value).toFixed(2))}{slider.unit ?? ""}</output></span>
            <input aria-label={slider.label} type="range" min={slider.min} max={slider.max} step={slider.step} value={values[slider.id] ?? slider.value} disabled={loading || !!error} onChange={(event): void => {
              const value = event.currentTarget.valueAsNumber;
              setValues((previous): Record<string, number> => ({ ...previous, [slider.id]: value }));
              runControl((): void => slider.onChange(value));
            }} />
          </label>)}
          <p className={styles.instructions} role="status">{message}</p>
          <a className={styles.reference} href={example.id === "digital-twin" ? "https://support.kqgeo.com:18700/#/webgl/examples/detail?id=9_0_1digitalCity2" : "https://support.kqgeo.com:18700/#/webgl/examples"} target="_blank" rel="noreferrer">{example.id === "digital-twin" ? "参考数字城市 2.0" : "参考示例目录"} ↗</a>
        </aside>
      </div>
      {example.id === "digital-twin" && !loading && !error && <DigitalCityOverview />}
      {session.chart && !loading && !error && <ProfileChart chart={session.chart} />}
      {example.id === "split" && <div className={styles.splitLine} style={{ left: `${(values.split ?? 0.5) * 100}%` }}><span>⇆</span></div>}
      {loading && !error && <div className={styles.loading} role="status">正在初始化地球与示例…</div>}
      {error && <div className={styles.error} role="alert"><h2>示例暂时无法加载</h2><p>{error}</p><button type="button" onClick={onReset}>重新加载</button></div>}
      <footer className={styles.footer}><span className={styles.dot} />CesiumJS <span>·</span> WGS84 <span>·</span> {error ? "加载异常" : loading ? "加载中" : "交互已就绪"}</footer>
    </section>
  );
}

export default function CesiumPage(): React.JSX.Element {
  const { exampleId } = useParams<{ exampleId: string }>();
  const [revision, setRevision] = useState(0);
  const example = getCesiumExample(exampleId);
  // 示例 ID 与重置计数组成 key，确保重置会重建整套 Viewer、会话及表单初值。
  return example ? <CesiumScene key={`${example.id}-${revision}`} example={example} onReset={(): void => setRevision((value: number): number => value + 1)} /> : <NotFound />;
}
