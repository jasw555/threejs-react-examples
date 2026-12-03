import { useEffect, useMemo, useState } from "react";
import { Html } from "@react-three/drei";
import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, NearestFilter, RepeatWrapping, SRGBColorSpace } from "three";
import { ExampleLayout } from "../ExampleLayout";
import { SceneCanvas } from "../SceneCanvas";
import { NumberControl, ToggleControl } from "../controls";
import type { ExamplePageProps } from "../types";

/** 两种采样共用同一份绘制规则，差异只来自纹理过滤器，便于公平比较。 */
function checkerTexture(nearest: boolean): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("无法创建本地棋盘纹理。");
  for (let y = 0; y < 8; y += 1) for (let x = 0; x < 8; x += 1) {
    context.fillStyle = (x + y) % 2 === 0 ? "#66d6e4" : "#16354e";
    context.fillRect(x * 8, y * 8, 8, 8);
  }
  context.fillStyle = "#ffbb6d";
  context.fillRect(0, 0, 64, 3);
  context.fillRect(0, 0, 3, 64);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.center.set(0.5, 0.5);
  // 放大用 magFilter；缩小用 minFilter。线性模式启用 mipmap，降低远处高频棋盘的闪烁。
  texture.magFilter = nearest ? NearestFilter : LinearFilter;
  texture.minFilter = nearest ? NearestFilter : LinearMipmapLinearFilter;
  return texture;
}

interface TextureComparisonProps { repeat: number; rotation: number; cubes: boolean }

function TextureComparison({ repeat, rotation, cubes }: TextureComparisonProps): React.JSX.Element {
  const nearest = useMemo(() => checkerTexture(true), []);
  const smooth = useMemo(() => checkerTexture(false), []);
  // 重复/旋转只更新 UV 变换矩阵，不重新画 Canvas、不重新上传位图纹理。
  useEffect((): void => {
    for (const texture of [nearest, smooth]) {
      texture.repeat.set(repeat, repeat);
      texture.rotation = rotation * Math.PI / 180;
    }
  }, [nearest, smooth, repeat, rotation]);
  // CanvasTexture 属于本组件创建的外部资源，材质卸载不会替我们释放纹理。
  useEffect((): (() => void) => (): void => { nearest.dispose(); smooth.dispose(); }, [nearest, smooth]);
  return <>{[nearest, smooth].map((texture: CanvasTexture, index: number): React.JSX.Element => <group key={index} position={[index === 0 ? -1.65 : 1.65, 0, 0]}>
    <mesh rotation={cubes ? [0.15, 0.35, 0] : [0, 0, 0]}>
      {cubes ? <boxGeometry args={[2.3, 2.3, 2.3]} /> : <planeGeometry args={[2.7, 2.7]} />}
      <meshStandardMaterial map={texture} roughness={0.65} />
    </mesh>
    <Html center position={[0, -1.7, 0]} style={{ pointerEvents: "none", color: "#d7f0ff", whiteSpace: "nowrap", fontSize: 13 }} zIndexRange={[1, 0]}>{index === 0 ? "最近邻采样" : "线性采样 + Mipmap"}</Html>
  </group>)}</>;
}

export function TexturesExample({ onReset }: ExamplePageProps): React.JSX.Element {
  const [repeat, setRepeat] = useState(2);
  const [rotation, setRotation] = useState(0);
  const [cubes, setCubes] = useState(false);
  return <ExampleLayout id="textures" onReset={onReset} status="本地 64 × 64 CanvasTexture；放大观察两种采样，橙边表示 UV 原点边界。" controls={<>
    <NumberControl label="UV 重复次数" value={repeat} min={1} max={8} step={0.25} unit="×" onChange={setRepeat} />
    <NumberControl label="纹理旋转" value={rotation} min={0} max={360} step={1} unit="°" onChange={setRotation} />
    <ToggleControl label="映射到立方体" checked={cubes} onChange={setCubes} />
  </>}><SceneCanvas camera={[0.5, 2, 8]}><TextureComparison repeat={repeat} rotation={rotation} cubes={cubes} /></SceneCanvas></ExampleLayout>;
}
