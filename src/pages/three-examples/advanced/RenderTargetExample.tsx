import { useMemo, useRef, useState } from "react";
import { createPortal, useFrame } from "@react-three/fiber";
import { useFBO } from "@react-three/drei";
import { PerspectiveCamera, Scene, type Mesh } from "three";
import { ExampleLayout } from "../ExampleLayout";
import { SceneCanvas } from "../SceneCanvas";
import { NumberControl, SelectControl, ToggleControl } from "../controls";
import type { ExamplePageProps } from "../types";

interface SourceSceneProps { speed: number; paused: boolean; shape: string }

function SourceScene({ speed, paused, shape }: SourceSceneProps): React.JSX.Element {
  // -2 优先级先更新源物体；Monitor 在 -1 渲染纹理，最后主场景自动渲染，画面不会晚一帧。
  const object = useRef<Mesh>(null);
  useFrame((_state, delta: number): void => {
    if (object.current && !paused) {
      object.current.rotation.y += Math.min(delta, 0.1) * speed;
      object.current.rotation.x += Math.min(delta, 0.1) * speed * 0.3;
    }
  }, -2);
  return <>
    <color attach="background" args={["#132746"]} />
    <ambientLight intensity={1.5} />
    <directionalLight position={[3, 4, 5]} intensity={4} color="#c0f7ff" />
    <pointLight position={[-3, 0, 1]} intensity={30} color="#df7cff" />
    <mesh ref={object}>
      {shape === "knot" ? <torusKnotGeometry args={[0.85, 0.28, 160, 24]} /> : <icosahedronGeometry args={[1.15, 0]} />}
      <meshStandardMaterial color={shape === "knot" ? "#65d9e4" : "#ffc178"} metalness={0.45} roughness={0.22} />
    </mesh>
    <gridHelper args={[10, 12, "#4c648c", "#304666"]} position={[0, -1.45, 0]} />
  </>;
}

interface MonitorProps extends SourceSceneProps { resolution: number }

function Monitor({ resolution, speed, paused, shape }: MonitorProps): React.JSX.Element {
  // Portal 将另一棵 R3F 子树挂到独立 Scene；它共享渲染器，但不加入主场景的灯光和拾取。
  const virtualScene = useMemo(() => new Scene(), []);
  const camera = useMemo((): PerspectiveCamera => {
    const value = new PerspectiveCamera(45, 1.6, 0.1, 100);
    value.position.set(3.2, 2.1, 4.8);
    value.lookAt(0, 0, 0);
    return value;
  }, []);
  const target = useFBO(resolution, Math.round(resolution / 1.6), { samples: 4 });
  // FBO 尺寸与屏幕平面同为 1.6 比例；useFBO 负责尺寸调整及退出时释放纹理/帧缓冲。
  useFrame(({ gl }): void => {
    const previousTarget = gl.getRenderTarget();
    // 离屏渲染结束后恢复原目标，主画布继续由 R3F 正常渲染。
    try { gl.setRenderTarget(target); gl.render(virtualScene, camera); }
    finally { gl.setRenderTarget(previousTarget); }
  }, -1);
  return <>
    {createPortal(<SourceScene speed={speed} paused={paused} shape={shape} />, virtualScene)}
    <mesh position={[0, 0.7, 0]} castShadow><boxGeometry args={[5.4, 3.525, 0.25]} /><meshStandardMaterial color="#253d52" metalness={0.6} roughness={0.3} /></mesh>
    {/* 离屏画面作为发光屏幕显示，使用 Basic 材质防止主场景灯光再次调制屏幕颜色。 */}
    <mesh position={[0, 0.7, 0.135]}><planeGeometry args={[5, 3.125]} /><meshBasicMaterial map={target.texture} toneMapped={false} /></mesh>
    <mesh position={[0, -1.25, -0.08]} castShadow><boxGeometry args={[0.4, 0.9, 0.5]} /><meshStandardMaterial color="#3b5569" metalness={0.5} /></mesh>
    <mesh position={[0, -1.7, 0]} castShadow><boxGeometry args={[2.1, 0.16, 1.1]} /><meshStandardMaterial color="#263e50" metalness={0.5} /></mesh>
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -1.8, 0]} receiveShadow><planeGeometry args={[16, 16]} /><meshStandardMaterial color="#122a3b" /></mesh>
    <gridHelper args={[16, 20, "#294b63", "#19394b"]} position={[0, -1.79, 0]} />
  </>;
}

export function RenderTargetExample({ onReset }: ExamplePageProps): React.JSX.Element {
  const [resolution, setResolution] = useState("512");
  const [shape, setShape] = useState("knot");
  const [speed, setSpeed] = useState(1);
  const [paused, setPaused] = useState(false);
  const pixels = Number(resolution);
  return <ExampleLayout id="render-target" onReset={onReset} status={`独立场景 → ${pixels} × ${Math.round(pixels / 1.6)} WebGLRenderTarget → 屏幕材质贴图`} controls={<>
    <SelectControl label="离屏分辨率" value={resolution} options={[{ label: "256 px", value: "256" }, { label: "512 px", value: "512" }, { label: "1024 px", value: "1024" }]} onChange={setResolution} />
    <SelectControl label="离屏场景物体" value={shape} options={[{ label: "环面纽结", value: "knot" }, { label: "二十面体", value: "icosahedron" }]} onChange={setShape} />
    <NumberControl label="物体旋转速度" value={speed} min={0.1} max={3} step={0.1} unit="×" onChange={setSpeed} />
    <ToggleControl label="暂停离屏动画" checked={paused} onChange={setPaused} />
  </>}><SceneCanvas camera={[5.5, 3.6, 7.5]} shadows><Monitor resolution={pixels} shape={shape} speed={speed} paused={paused} /></SceneCanvas></ExampleLayout>;
}
