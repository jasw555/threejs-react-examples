import { type ComponentRef, useEffect, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { MeshReflectorMaterial } from "@react-three/drei";
import { Mesh } from "three";
import { ExampleLayout } from "../ExampleLayout";
import { SceneCanvas } from "../SceneCanvas";
import { NumberControl, SelectControl, ToggleControl } from "../controls";
import type { ExamplePageProps } from "../types";
import { advanceRotation } from "./math";

function ReflectionScene({ enabled, resolution, roughness, animate }: { enabled: boolean; resolution: number; roughness: number; animate: boolean }): React.JSX.Element {
  // 这里使用平面镜像相机，反射内容来自同一场景的额外渲染，并非预先绘制的环境贴图。
  const knot = useRef<Mesh>(null);
  const reflector = useRef<ComponentRef<typeof MeshReflectorMaterial>>(null);
  useEffect(() => {
    // 当前 drei 不清理离屏目标；提前捕获，避免卸载时 ref 已被清空。
    const reflectionTarget = reflector.current?.tDiffuse?.renderTarget;
    const blurTarget = reflector.current?.tDiffuseBlur?.renderTarget;
    // key=resolution 使分辨率变更成为明确的资源所有权边界；旧目标在该 effect 清理中释放。
    return (): void => { reflectionTarget?.dispose(); blurTarget?.dispose(); };
  }, [enabled, resolution]);
  useFrame((_state, delta): void => {
    if (!knot.current) return;
    // 与多视口相同地限制长帧；镜面只改变渲染次数，不能让后台恢复时物体额外转过一大段。
    knot.current.rotation.x = advanceRotation(knot.current.rotation.x, delta, 0.4, animate);
    knot.current.rotation.y = advanceRotation(knot.current.rotation.y, delta, 0.6, animate);
  });
  return <><mesh ref={knot} position={[0, 1.7, 0]}><torusKnotGeometry args={[0.85, 0.26, 96, 16]} /><meshStandardMaterial color="#54dcc8" metalness={0.3} roughness={0.25} /></mesh><mesh position={[-2.5, 0.8, 0.3]}><boxGeometry args={[1.2, 1.6, 1.2]} /><meshStandardMaterial color="#b0a0fc" /></mesh><mesh position={[2.2, 0.85, -0.4]}><sphereGeometry args={[0.85, 32, 24]} /><meshStandardMaterial color="#ffb969" /></mesh><mesh rotation={[-Math.PI / 2, 0, 0]}>{/* 反射材质内部用镜像相机和离屏目标重新渲染当前场景。 */}<planeGeometry args={[12, 12]} />{enabled ? <MeshReflectorMaterial ref={reflector} key={resolution} resolution={resolution} color="#a6bfca" metalness={0.6} roughness={roughness} mirror={0.85} mixStrength={1.5} /> : <meshStandardMaterial color="#263f4d" roughness={roughness} />}</mesh></>;
}

export function ReflectorExample({ onReset }: ExamplePageProps): React.JSX.Element {
  // 反射分辨率控制 FBO 像素成本；roughness 控制表面 BRDF，未开启模糊通道时不会模糊反射图像。
  const [enabled, setEnabled] = useState(true), [resolution, setResolution] = useState(512), [roughness, setRoughness] = useState(0.15), [animate, setAnimate] = useState(true);
  return <ExampleLayout id="reflector" onReset={onReset} status="平面反射每帧增加一次场景渲染。调低纹理分辨率可降低开销；镜面支持任意观察角度。" controls={<><ToggleControl label="开启镜面反射" checked={enabled} onChange={setEnabled} /><SelectControl label="反射分辨率" value={String(resolution)} onChange={(value): void => setResolution(Number(value))} options={[256, 512, 1024].map((value) => ({ value: String(value), label: `${value} × ${value}` }))} /><NumberControl label="地面粗糙度" value={roughness} min={0} max={1} step={0.05} onChange={setRoughness} /><ToggleControl label="物体旋转" checked={animate} onChange={setAnimate} /></>}><SceneCanvas camera={[7, 5, 9]}><ReflectionScene enabled={enabled} resolution={resolution} roughness={roughness} animate={animate} /></SceneCanvas></ExampleLayout>;
}
