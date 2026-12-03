import { useEffect, useMemo, useState } from "react";
import { type ThreeEvent } from "@react-three/fiber";
import { CanvasTexture, Euler, Mesh, Object3D, SRGBColorSpace, Vector3 } from "three";
import { DecalGeometry } from "three/examples/jsm/geometries/DecalGeometry.js";
import { ExampleLayout } from "../ExampleLayout";
import { SceneCanvas } from "../SceneCanvas";
import { ActionButton, NumberControl } from "../controls";
import type { ExamplePageProps } from "../types";

interface Decal { id: number; point: Vector3; rotation: Euler; size: number }
function createStamp(): CanvasTexture {
  const canvas = document.createElement("canvas"); canvas.width = 256; canvas.height = 256;
  const context = canvas.getContext("2d");
  if (context) {
    context.fillStyle = "#ffc06d"; context.beginPath(); context.arc(128, 128, 116, 0, Math.PI * 2); context.fill();
    context.strokeStyle = "#153049"; context.lineWidth = 8; context.stroke();
    context.fillStyle = "#153049"; context.font = "bold 78px sans-serif"; context.textAlign = "center"; context.textBaseline = "middle"; context.fillText("3D", 128, 130);
  }
  const texture = new CanvasTexture(canvas); texture.colorSpace = SRGBColorSpace; return texture;
}
function ProjectedDecal({ decal, target, texture }: { decal: Decal; target: Mesh; texture: CanvasTexture }): React.JSX.Element {
  // DecalGeometry 按投影盒裁切目标三角形，生成独立贴花网格；移除贴花时必须释放此临时几何。
  const geometry = useMemo(() => new DecalGeometry(target, decal.point, decal.rotation, new Vector3(decal.size, decal.size, decal.size)), [target, decal]);
  useEffect(() => (): void => geometry.dispose(), [geometry]);
  // polygonOffset 避免贴花与球面共面闪烁；depthWrite=false 让透明边缘不遮住后续贴花。
  return <mesh geometry={geometry} renderOrder={decal.id + 1}><meshStandardMaterial map={texture} transparent depthWrite={false} polygonOffset polygonOffsetFactor={-4} roughness={0.8} /></mesh>;
}
function DecalScene({ size, angle, onCount }: { size: number; angle: number; onCount: (count: number) => void }): React.JSX.Element {
  const [target, setTarget] = useState<Mesh | null>(null);
  const texture = useMemo(() => createStamp(), []);
  const [decals, setDecals] = useState<Decal[]>([]);
  useEffect(() => (): void => texture.dispose(), [texture]);
  const add = (event: ThreeEvent<MouseEvent>): void => {
    // 事件点是世界坐标，法线由球体局部空间转到世界空间；投影器沿该法线朝外，Z 旋转控制图案角度。
    // 球体没有非均匀缩放，因此 transformDirection 足以转换法线；扩展到缩放模型需使用法线矩阵。
    if (event.delta > 3 || !event.face || !target || decals.length >= 40) return;
    event.stopPropagation();
    const normal = event.face.normal.clone().transformDirection(target.matrixWorld);
    const projector = new Object3D(); projector.position.copy(event.point); projector.lookAt(event.point.clone().add(normal)); projector.rotateZ(angle * Math.PI / 180);
    const next = [...decals, { id: decals.length, point: event.point.clone(), rotation: projector.rotation.clone(), size }];
    setDecals(next); onCount(next.length);
  };
  return <><mesh ref={setTarget} onClick={add}><sphereGeometry args={[2, 64, 48]} /><meshStandardMaterial color="#367c98" roughness={0.5} /></mesh>{target && decals.map((decal) => <ProjectedDecal key={decal.id} decal={decal} target={target} texture={texture} />)}<gridHelper position={[0, -2.1, 0]} args={[10, 20, "#235264", "#173143"]} /></>;
}

export function DecalsExample({ onReset }: ExamplePageProps): React.JSX.Element {
  const [size, setSize] = useState(1.2), [angle, setAngle] = useState(0), [revision, setRevision] = useState(0), [count, setCount] = useState(0);
  return <ExampleLayout id="decals" onReset={onReset} status={`点击球体表面放置贴花，拖动只旋转视角。已放置 ${count} / 40 个；尺寸和角度作用于下一张贴花。`} controls={<><NumberControl label="贴花尺寸" value={size} min={0.3} max={2} onChange={setSize} /><NumberControl label="贴花旋转" value={angle} min={-180} max={180} step={5} unit="°" onChange={setAngle} /><ActionButton onClick={(): void => { setRevision((value) => value + 1); setCount(0); }}>清除贴花</ActionButton></>}><SceneCanvas camera={[0, 1, 8]}><DecalScene key={revision} size={size} angle={angle} onCount={setCount} /></SceneCanvas></ExampleLayout>;
}
