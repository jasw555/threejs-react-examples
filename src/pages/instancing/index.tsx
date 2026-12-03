/** 参考 Three.js 的 webgl_instancing_performance 和 webgl_instancing_raycast。 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Canvas, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import {
  BoxGeometry,
  Color,
  DynamicDrawUsage,
  InstancedMesh,
  MeshStandardMaterial,
  Object3D,
  PerspectiveCamera,
  Sphere,
  type WebGLRenderer,
} from "three";
import { DEFAULT_CANVAS_DPR, DEFAULT_CANVAS_GL } from "@/three/canvas";
import {
  type IResettableControls,
  resetControls,
} from "@/three/controls";
import { configureRenderer } from "@/three/renderer";
import { createCanvasEvents } from "@/three/createCanvasEvents";
import styles from "./index.module.scss";

const MIN_GRID_SIZE = 4;
const MAX_GRID_SIZE = 16;
const DEFAULT_GRID_SIZE = 10;
const INSTANCE_SPACING = 1.35;

interface IInstancingControls extends IResettableControls {
  target: {
    set: (x: number, y: number, z: number) => void;
  };
  update: () => void;
  saveState: () => void;
  maxDistance: number;
}

export interface InstanceCameraProps {
  gridSize: number;
  controlsRef: RefObject<IInstancingControls | null>;
}

/** 等相机和控件都挂载后，按整个阵列的包围球取景。 */
function InstanceCamera({ gridSize, controlsRef }: InstanceCameraProps): React.JSX.Element {
  const camera = useThree((state) => state.camera);
  const size = useThree((state) => state.size);
  const bindControls = useCallback((instance: IInstancingControls | null): void => {
    controlsRef.current = instance;
  }, [controlsRef]);
  useLayoutEffect((): void => {
    const controls = controlsRef.current;
    if (!(camera instanceof PerspectiveCamera) || !controls) return;
    const radius = Math.sqrt(3) * (((gridSize - 1) * INSTANCE_SPACING) / 2 + 0.44 * 1.055) + 0.14;
    const vertical = camera.fov * Math.PI / 360;
    const horizontal = Math.atan(Math.tan(vertical) * size.width / Math.max(1, size.height));
    const distance = Math.max(14, radius / Math.sin(Math.min(vertical, horizontal)) * 1.12);
    controls.maxDistance = Math.max(42, distance * 2);
    camera.position.set(0.86, 0.72, 1).setLength(distance);
    controls.target.set(0, 0, 0);
    controls.update();
    controls.saveState();
  }, [camera, controlsRef, gridSize, size.width, size.height]);
  return <OrbitControls ref={bindControls} makeDefault enableDamping dampingFactor={0.08}
    minDistance={7} maxPolarAngle={Math.PI * 0.82} target={[0, 0, 0]} />;
}

interface IInstanceData {
  position: [number, number, number];
  phase: number;
  hue: number;
}

function createInstanceData(gridSize: number): IInstanceData[] {
  const instances: IInstanceData[] = [];
  const offset = ((gridSize - 1) * INSTANCE_SPACING) / 2;

  for (let x = 0; x < gridSize; x += 1) {
    for (let y = 0; y < gridSize; y += 1) {
      for (let z = 0; z < gridSize; z += 1) {
        const normalizedHeight = y / Math.max(1, gridSize - 1);
        const diagonal = (x + z) / Math.max(1, (gridSize - 1) * 2);

        instances.push({
          position: [
            x * INSTANCE_SPACING - offset,
            y * INSTANCE_SPACING - offset,
            z * INSTANCE_SPACING - offset,
          ],
          phase: (x * 0.83 + y * 1.37 + z * 0.61) % (Math.PI * 2),
          hue: 0.52 + normalizedHeight * 0.12 + diagonal * 0.08,
        });
      }
    }
  }

  return instances;
}

function Instancing(): React.JSX.Element {
  const meshRef = useRef<InstancedMesh | null>(null);
  const controlsRef = useRef<IInstancingControls | null>(null);
  const rendererRef = useRef<WebGLRenderer | null>(null);
  const dummy = useMemo(() => new Object3D(), []);

  const [gridSize, setGridSize] = useState(DEFAULT_GRID_SIZE);
  const [hoveredInstanceId, setHoveredInstanceId] = useState<number | null>(
    null,
  );
  const [selectedInstanceId, setSelectedInstanceId] = useState<number | null>(
    null,
  );

  const instances = useMemo(() => createInstanceData(gridSize), [gridSize]);
  const instanceCount = instances.length;

  /** 在首次绘制前写好全部矩阵，避免方块挤在原点。 */
  const instancedMesh = useMemo(() => {
    const mesh = new InstancedMesh(
      new BoxGeometry(0.88, 0.88, 0.88),
      new MeshStandardMaterial({
        // 颜色来自 instanceColor，方块几何没有逐顶点 color 属性。
        color: "#ffffff",
        roughness: 0.27,
        metalness: 0.22,
      }),
      instanceCount,
    );
    const initialDummy = new Object3D();
    const color = new Color();

    instances.forEach((instance, index) => {
      initialDummy.position.set(...instance.position);
      initialDummy.rotation.set(
        instance.phase * 0.04,
        instance.phase * 0.06,
        0,
      );
      initialDummy.updateMatrix();
      mesh.setMatrixAt(index, initialDummy.matrix);

      color.setHSL(instance.hue, 0.72, 0.48);
      mesh.setColorAt(index, color);
    });

    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor?.setUsage(DynamicDrawUsage);
    if (mesh.instanceColor) {
      mesh.instanceColor.needsUpdate = true;
    }
    mesh.frustumCulled = false;
    // 拾取仍会检查包围球。半径要覆盖角落实例、旋转后的方块和上下浮动。
    const halfExtent = ((gridSize - 1) * INSTANCE_SPACING) / 2;
    mesh.boundingSphere = new Sphere(undefined, Math.sqrt(3) * (halfExtent + 0.44 * 1.055) + 0.14);

    return mesh;
  }, [gridSize, instanceCount, instances]);

  /** R3F 的 primitive 由调用方持有，阵列替换时一并释放实例缓冲、几何和材质。 */
  useEffect((): (() => void) => (): void => {
    instancedMesh.geometry.dispose();
    instancedMesh.material.dispose();
    instancedMesh.dispose();
  }, [instancedMesh]);

  const updateInstanceColors = useCallback(
    (mesh: InstancedMesh): void => {
      const color = new Color();
      instances.forEach((instance, index) => {
        if (index === selectedInstanceId) {
          color.set("#ffd166");
        } else if (index === hoveredInstanceId) {
          color.set("#ffffff");
        } else {
          color.setHSL(instance.hue, 0.72, 0.48);
        }

        mesh.setColorAt(index, color);
      });

      if (mesh.instanceColor) {
        mesh.instanceColor.setUsage(DynamicDrawUsage);
        mesh.instanceColor.needsUpdate = true;
      }
    },
    [hoveredInstanceId, instances, selectedInstanceId],
  );

  useEffect(() => {
    /** Canvas 子树可能比页面 effect 更晚挂载，下一帧再读网格 ref。 */
    const frameId = window.requestAnimationFrame(() => {
      const mesh = meshRef.current;
      if (!mesh) return;

      updateInstanceColors(mesh);
    });

    return () => window.cancelAnimationFrame(frameId);
  }, [updateInstanceColors]);

  useEffect(() => {
    let frameId: number | null = null;

    const animate = (time: number): void => {
      const seconds = time / 1000;
      const mesh = meshRef.current;

      if (mesh) {
        instances.forEach((instance, index) => {
          const wave = Math.sin(seconds * 1.35 + instance.phase) * 0.14;
          const pulse = 1 + Math.sin(seconds * 1.8 + instance.phase) * 0.055;

          dummy.position.set(
            instance.position[0],
            instance.position[1] + wave,
            instance.position[2],
          );
          dummy.rotation.set(
            seconds * 0.18 + instance.phase * 0.04,
            seconds * 0.26 + instance.phase * 0.06,
            0,
          );
          dummy.scale.setScalar(pulse);
          dummy.updateMatrix();
          mesh.setMatrixAt(index, dummy.matrix);
        });

        mesh.instanceMatrix.setUsage(DynamicDrawUsage);
        mesh.instanceMatrix.needsUpdate = true;
      }

      frameId = window.requestAnimationFrame(animate);
    };

    frameId = window.requestAnimationFrame(animate);

    return () => {
      if (frameId !== null) {
        window.cancelAnimationFrame(frameId);
      }
    };
  }, [dummy, instances]);

  const handlePointerMove = useCallback(
    (event: { instanceId?: number; stopPropagation: () => void }): void => {
      event.stopPropagation();
      if (event.instanceId !== undefined) {
        setHoveredInstanceId(event.instanceId);
      }
    },
    [],
  );

  const handleInstanceClick = useCallback(
    (event: { instanceId?: number; delta: number; stopPropagation: () => void }): void => {
      event.stopPropagation();
      // 拖动镜头后也可能命中实例，只处理短距离点击。
      if (event.delta > 3 || event.instanceId === undefined) return;

      setSelectedInstanceId((current) =>
        current === event.instanceId ? null : event.instanceId ?? null,
      );
    },
    [],
  );

  const handleReset = useCallback((): void => {
    resetControls(controlsRef.current);
    setHoveredInstanceId(null);
    setSelectedInstanceId(null);
  }, []);

  return (
    <section className={styles.container} aria-label="Three.js 实例化渲染示例">
      <Canvas events={createCanvasEvents}
        className={styles.canvas}
        camera={{
          position: [12, 10, 14],
          fov: 48,
          near: 0.1,
          far: 200,
        }}
        dpr={DEFAULT_CANVAS_DPR}
        gl={DEFAULT_CANVAS_GL}
        onCreated={({ gl }) => {
          rendererRef.current = gl;
          configureRenderer(gl);
        }}
        fallback={
          <div className={styles.canvasFallback} role="alert">
            当前浏览器无法创建 WebGL 画布，请尝试开启硬件加速。
          </div>
        }
      >
        <color attach="background" args={["#07111f"]} />
        <ambientLight intensity={1.1} color="#b8d8ff" />
        <directionalLight position={[5, 9, 6]} intensity={2.4} color="#fff4dc" />

        <primitive
          key={gridSize}
          object={instancedMesh}
          ref={meshRef}
          onPointerMove={handlePointerMove}
          onPointerOut={() => setHoveredInstanceId(null)}
          onClick={handleInstanceClick}
        />

        <gridHelper
          args={[28, 28, "#31506a", "#122a43"]}
          position={[0, -((gridSize - 1) * INSTANCE_SPACING) / 2 - 0.6, 0]}
        />

        <InstanceCamera gridSize={gridSize} controlsRef={controlsRef} />
      </Canvas>

      <div className={styles.overlay}>
        <section className={styles.heroPanel}>
          <p className={styles.eyebrow}>PERFORMANCE / 05</p>
          <h1>实例化渲染</h1>
          <p className={styles.description}>
            用一个 InstancedMesh 绘制大量动态方块。移动鼠标查看实例级拾取，点击任意方块
            可以保留选中状态。
          </p>
          <div className={styles.tags}>
            <span>InstancedMesh</span>
            <span>instanceMatrix</span>
            <span>Raycast</span>
          </div>
        </section>

        <aside className={styles.controlPanel} aria-label="实例化渲染设置">
          <div className={styles.panelHeading}>
            <div>
              <p className={styles.panelKicker}>INSTANCING</p>
              <h2>实例阵列</h2>
            </div>
            <button type="button" onClick={handleReset} className={styles.resetButton}>
              ↺ 复位
            </button>
          </div>

          <label className={styles.settingRow}>
            <span>
              <b>网格边长</b>
              <small>实例总数 = 边长³</small>
            </span>
            <output>{gridSize}</output>
            <input
              aria-label="网格边长"
              type="range"
              min={MIN_GRID_SIZE}
              max={MAX_GRID_SIZE}
              step="1"
              value={gridSize}
              onChange={(event) => {
                setGridSize(event.currentTarget.valueAsNumber);
                setHoveredInstanceId(null);
                setSelectedInstanceId(null);
              }}
            />
          </label>

          <div className={styles.metrics}>
            <div>
              <span>实例数量</span>
              <strong>{instanceCount.toLocaleString("zh-CN")}</strong>
            </div>
            <div>
              <span>绘制批次</span>
              <strong>1</strong>
            </div>
            <div>
              <span>当前命中</span>
              <strong>
                {selectedInstanceId === null ? "—" : `#${selectedInstanceId}`}
              </strong>
            </div>
          </div>

          <p className={styles.tip}>
            一个普通 Mesh 对应一个场景节点；实例化渲染则共享几何体和材质，只更新矩阵缓冲区。
          </p>
        </aside>

        <div className={styles.footerHint}>
          <span className={styles.statusDot} />
          <span>拖拽旋转 · 滚轮缩放 · 移动拾取 · 点击选中</span>
        </div>
      </div>
    </section>
  );
}

export default Instancing;
