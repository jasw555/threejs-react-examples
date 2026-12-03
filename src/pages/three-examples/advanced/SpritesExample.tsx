import { useEffect, useMemo, useState } from "react";
import { CanvasTexture, SRGBColorSpace } from "three";
import { ExampleLayout } from "../ExampleLayout";
import { SceneCanvas } from "../SceneCanvas";
import { NumberControl, ToggleControl } from "../controls";
import type { ExamplePageProps } from "../types";

function createLabelTexture(label: string): CanvasTexture {
  // 本地 Canvas 只提供像素内容；Sprite 在 GPU 中把四边形转向相机，文字不会随楼体旋转。
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 96;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("无法创建本地标注纹理。");
  context.fillStyle = "#12384fee";
  context.beginPath(); context.roundRect(3, 3, 250, 90, 18); context.fill();
  context.strokeStyle = "#65dce3"; context.lineWidth = 3; context.stroke();
  context.fillStyle = "#e4ffff"; context.font = '500 33px "Microsoft YaHei", sans-serif';
  context.textAlign = "center"; context.textBaseline = "middle"; context.fillText(label, 128, 48);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

interface WorldLabelProps { name: string; position: [number, number, number]; attenuation: boolean; occlusion: boolean; size: number }

function WorldLabel({ name, position, attenuation, occlusion, size }: WorldLabelProps): React.JSX.Element {
  const texture = useMemo(() => createLabelTexture(name), [name]);
  useEffect((): (() => void) => (): void => texture.dispose(), [texture]);
  const width = (attenuation ? 1.8 : 0.2) * size;
  // 衰减模式的尺寸是世界单位；关闭衰减后尺寸不再除以相机距离，所以使用较小基准值。
  // sizeAttenuation 是 Shader 编译分支，key 保证切换时重新编译；depthTest 独立控制遮挡。
  return <group position={position}>
    <mesh><cylinderGeometry args={[0.09, 0.09, 1.1, 12]} /><meshStandardMaterial color="#498b9f" /></mesh>
    <mesh position={[0, -0.55, 0]}><sphereGeometry args={[0.2, 20, 12]} /><meshStandardMaterial color="#5cdae0" /></mesh>
    <sprite position={[0, 0.75, 0]} scale={[width, width * 0.375, 1]}><spriteMaterial key={String(attenuation)} map={texture} transparent depthWrite={false} depthTest={occlusion} sizeAttenuation={attenuation} /></sprite>
  </group>;
}

export function SpritesExample({ onReset }: ExamplePageProps): React.JSX.Element {
  const [attenuation, setAttenuation] = useState(true);
  const [occlusion, setOcclusion] = useState(true);
  const [blocker, setBlocker] = useState(true);
  const [size, setSize] = useState(1);
  return <ExampleLayout id="sprites" onReset={onReset} status="Sprite 始终朝向相机；旋转镜头观察后方标注遮挡，缩放比较距离衰减。所有标注均为演示。" controls={<>
    <ToggleControl label="尺寸随距离衰减" checked={attenuation} onChange={setAttenuation} />
    <ToggleControl label="接受场景遮挡" checked={occlusion} onChange={setOcclusion} />
    <ToggleControl label="显示遮挡物" checked={blocker} onChange={setBlocker} />
    <NumberControl label="标注大小" value={size} min={0.6} max={1.6} step={0.1} unit="×" onChange={setSize} />
  </>}><SceneCanvas camera={[4, 3, 7]}>
    <WorldLabel name="监测点 A" position={[-2.5, 0.5, 1.6]} attenuation={attenuation} occlusion={occlusion} size={size} />
    <WorldLabel name="设备点 B" position={[2.4, 0.5, 1.5]} attenuation={attenuation} occlusion={occlusion} size={size} />
    <WorldLabel name="仓储点 C" position={[-0.6, 0.5, -2.4]} attenuation={attenuation} occlusion={occlusion} size={size} />
    <WorldLabel name="服务点 D" position={[1.6, 0.5, -3]} attenuation={attenuation} occlusion={occlusion} size={size} />
    {blocker && <mesh position={[0, 0.85, 0]}><boxGeometry args={[2.4, 2.7, 1.2]} /><meshStandardMaterial color="#4c7089" roughness={0.5} /></mesh>}
    <gridHelper args={[12, 20, "#315770", "#1c394c"]} position={[0, -0.5, 0]} />
  </SceneCanvas></ExampleLayout>;
}
