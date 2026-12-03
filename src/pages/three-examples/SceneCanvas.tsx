import { Component, type ReactNode } from "react";
import { Canvas } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { DEFAULT_CANVAS_DPR, DEFAULT_CANVAS_GL } from "@/three/canvas";
import { configureRenderer } from "@/three/renderer";
import { createCanvasEvents } from "@/three/createCanvasEvents";

export interface SceneCanvasProps { children: ReactNode; camera?: [number, number, number]; shadows?: boolean; orbit?: boolean; lighting?: boolean }
interface SceneErrorState { error: string }

/** 场景资源加载失败时保留页面控件，重置示例会重新挂载整个边界。 */
class SceneErrorBoundary extends Component<{ children: ReactNode }, SceneErrorState> {
  state: SceneErrorState = { error: "" };
  static getDerivedStateFromError(error: unknown): SceneErrorState { return { error: error instanceof Error ? error.message : "无法加载三维场景" }; }
  render(): ReactNode { return this.state.error ? <div role="alert" style={{ position: "absolute", top: "50%", left: "25%", maxWidth: "50%", color: "#ffc5bd" }}>场景加载失败：{this.state.error}。请点击“重置示例”重试。</div> : this.props.children; }
}

export function SceneCanvas({ children, camera = [6, 4, 7], shadows = false, orbit = true, lighting = true }: SceneCanvasProps): React.JSX.Element {
  // 每个示例拥有自己的 R3F root，切页/重置会一起销毁渲染器、帧订阅与声明式网格。
  // DPR 上限限制高分屏像素开销；percentage 对应当前 Three.js 的 PCF 阴影实现。
  return <SceneErrorBoundary><Canvas events={createCanvasEvents} camera={{ position: camera, fov: 45, near: 0.1, far: 1000 }} shadows={shadows ? "percentage" : false} dpr={DEFAULT_CANVAS_DPR} gl={DEFAULT_CANVAS_GL} onCreated={({ gl }): void => configureRenderer(gl)} fallback={<div role="alert">当前浏览器无法创建 WebGL 画布，请开启硬件加速。</div>}>
    <color attach="background" args={["#07111e"]} />
    {lighting && <><ambientLight intensity={0.6} /><directionalLight position={[5, 7, 4]} intensity={3} castShadow={shadows} shadow-mapSize={[1024, 1024]} shadow-normalBias={0.03} /></>}
    {children}
    {/* makeDefault 将控制器登记到 R3F store，编辑示例可在拖动手柄时临时停用它。
        Drei 会跟随 store.camera 的变化重建控制器，透视/正交切换共用这一入口。 */}
    {orbit && <OrbitControls makeDefault minDistance={2} maxDistance={35} enableDamping />}
  </Canvas></SceneErrorBoundary>;
}
