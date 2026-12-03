import { useEffect, useState } from "react";
import { Box3, Group, Mesh, MeshStandardMaterial, Texture, Vector3, type Material } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { ExampleLayout } from "../ExampleLayout";
import { SceneCanvas } from "../SceneCanvas";
import { ActionButton, NumberControl, ToggleControl } from "../controls";
import type { ExamplePageProps } from "../types";

/** 此示例不缓存模型，每次退出都释放本次加载持有的几何、材质与纹理。 */
function disposeModel(root: Group): void {
  // 材质/纹理可能由多个 Mesh 共享，用 Set 去重；primitive 对象的所有权留在加载层。
  const materials = new Set<Material>();
  const textures = new Set<Texture>();
  root.traverse((object): void => {
    if (!(object instanceof Mesh)) return;
    object.geometry.dispose();
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) materials.add(material);
  });
  for (const material of materials) {
    for (const value of Object.values(material)) if (value instanceof Texture) textures.add(value);
    material.dispose();
  }
  for (const texture of textures) texture.dispose();
}

interface ImportedModelProps { object: Group; scale: number; heading: number; wireframe: boolean }

function ImportedModel({ object, scale, heading, wireframe }: ImportedModelProps): React.JSX.Element {
  useEffect((): void => {
    object.traverse((child): void => {
      if (!(child instanceof Mesh)) return;
      child.castShadow = true;
      child.receiveShadow = true;
      for (const material of Array.isArray(child.material) ? child.material : [child.material]) {
        if (material instanceof MeshStandardMaterial) material.wireframe = wireframe;
      }
    });
  }, [object, wireframe]);
  return <group scale={scale} rotation={[0, heading * Math.PI / 180, 0]}><primitive object={object} dispose={null} /></group>;
}

export function ModelLoaderExample({ onReset }: ExamplePageProps): React.JSX.Element {
  const [model, setModel] = useState<Group | null>(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [scale, setScale] = useState(1);
  const [heading, setHeading] = useState(25);
  const [wireframe, setWireframe] = useState(false);
  useEffect((): (() => void) => {
    const controller = new AbortController();
    let active = true;
    let loaded: Group | undefined;
    // fetch 可取消，GLTF 解析阶段无法使用 AbortSignal；active 阻止迟到结果覆盖新页面并负责释放。
    const load = async (): Promise<void> => {
      try {
        const url = new URL(`${import.meta.env.BASE_URL}cesium-demo/buildings.glb`, document.baseURI);
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok) throw new Error(`本地 GLB 加载失败（HTTP ${response.status}）。`);
        const bytes = await response.arrayBuffer();
        const gltf = await new GLTFLoader().parseAsync(bytes, new URL("./", url).href);
        loaded = gltf.scene;
        if (!active) { disposeModel(loaded); loaded = undefined; return; }
        const bounds = new Box3().setFromObject(loaded);
        const size = bounds.getSize(new Vector3());
        const extent = Math.max(size.x, size.y, size.z);
        if (!Number.isFinite(extent) || extent <= 0) throw new Error("模型没有可显示的几何范围。");
        const center = bounds.getCenter(new Vector3());
        // 先将原模型中心移到原点，再在外层统一缩放到最长边 4；保留 glTF 内部节点关系。
        loaded.position.sub(center);
        const normalized = new Group();
        normalized.add(loaded);
        normalized.scale.setScalar(4 / extent);
        loaded = normalized;
        setModel(normalized);
      } catch (cause: unknown) {
        if (active) setError(cause instanceof Error ? cause.message : "模型加载失败，请重试。");
      }
    };
    void load();
    return (): void => { active = false; controller.abort(); if (loaded) disposeModel(loaded); };
  }, [revision]);
  return <ExampleLayout id="model-loader" onReset={onReset} status={error ? "资源加载失败" : model ? "已加载本地原创 glTF 2.0 建筑；按包围盒归一化显示。" : "正在请求并解析本地 GLB…"} controls={<>
    {error && <p role="alert">{error}</p>}
    {!model && !error && <p role="status">模型加载中…</p>}
    <NumberControl label="模型比例" value={scale} min={0.5} max={1.6} step={0.1} onChange={setScale} />
    <NumberControl label="模型朝向" value={heading} min={0} max={360} step={1} unit="°" onChange={setHeading} />
    <ToggleControl label="线框显示" checked={wireframe} onChange={setWireframe} />
    <ActionButton onClick={(): void => { setModel(null); setError(""); setRevision((value: number): number => value + 1); }}>重新加载模型</ActionButton>
  </>}><SceneCanvas camera={[7, 5, 8]} shadows>
    {model && <ImportedModel object={model} scale={scale} heading={heading} wireframe={wireframe} />}
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -2.1, 0]} receiveShadow><planeGeometry args={[16, 16]} /><meshStandardMaterial color="#162a3b" roughness={0.85} /></mesh>
    <gridHelper args={[16, 16, "#25465d", "#1a3347"]} position={[0, -2.08, 0]} />
  </SceneCanvas></ExampleLayout>;
}
