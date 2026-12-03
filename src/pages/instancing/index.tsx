/**
 * InstancedMesh 高性能实例化示例。
 *
 * 这个页面参考官方 webgl_instancing_performance 和 webgl_instancing_raycast 示例，
 * 用一个几何体和一个材质绘制大量立方体实例。每个实例只保存自己的矩阵和颜色，
 * 不为每个方块创建独立 React 节点，从而把“数量很多”与“Draw Call 很少”对应起来。
 *
 * 页面还保留了实例级射线拾取：鼠标移动和点击时，Three.js 会通过 instanceId 告诉我们
 * 命中了哪一个实例，页面只更新那个实例的颜色，不会把全部网格拆成独立 Mesh。
 */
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

/** 网格边长下限；至少保留 4³ 个实例，方便观察实例化差异。 */
const MIN_GRID_SIZE = 4;
/** 网格边长上限；16³ 已足以体现数量效果，同时避免普通设备持续承担过高更新量。 */
const MAX_GRID_SIZE = 16;
/** 页面首次进入时的默认边长，对应 1,000 个实例。 */
const DEFAULT_GRID_SIZE = 10;
/** 相邻实例中心之间的世界坐标距离，略大于方块尺寸以留下间隙。 */
const INSTANCE_SPACING = 1.35;

/**
 * 实例页只使用 OrbitControls 的这几个能力：复位、修改观察目标、立即同步和保存状态。
 * 显式声明最小接口，可以避免把 Drei 控制器的全部实现细节扩散到页面业务代码中。
 */
interface IInstancingControls extends IResettableControls {
  /** 控制器当前观察目标；实例阵列始终围绕世界原点展开。 */
  target: {
    set: (x: number, y: number, z: number) => void;
  };
  /** 立即把 target 和相机位置同步到控制器内部状态。 */
  update: () => void;
  /** 把当前相机位置保存为 reset() 的新基准。 */
  saveState: () => void;
  /** 自动取景后同步缩放上限，避免控制器把相机又拉回阵列内部。 */
  maxDistance: number;
}

export interface InstanceCameraProps {
  gridSize: number;
  controlsRef: RefObject<IInstancingControls | null>;
}

/**
 * 在 Canvas 内部完成取景：此处相机与控件都已挂载，不依赖父页面猜测「下一 RAF 就绪」。
 * 阵列变大或画布变窄时，按包围球与较小的视野角计算距离，使整个阵列保留在视野内。
 */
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

/** 一个实例在网格中的静态数据；动态波动由动画循环实时计算。 */
interface IInstanceData {
  /** 实例未动画时的基础位置。 */
  position: [number, number, number];
  /** 每个实例独立的波动相位，避免所有方块同步上下移动。 */
  phase: number;
  /** 默认颜色的 HSL 色相。 */
  hue: number;
}

/**
 * 根据网格边长生成实例数据。
 *
 * 这里使用三重循环是为了让每个实例拥有稳定的索引和坐标；真正的 Mesh 仍然只有一个，
 * 循环不会创建 React 元素，也不会增加 Draw Call。
 */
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

/** 实例化渲染页面。 */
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

  /**
   * 在 React 渲染阶段就创建完整的 InstancedMesh。
   *
   * 如果等到 effect 或第一帧才调用 setColorAt，WebGLRenderer 可能已经依据空的
   * instanceColor 缓冲区编译材质；这里预先写入矩阵和颜色，让首帧即可正确显示。
   */
  const instancedMesh = useMemo(() => {
    const mesh = new InstancedMesh(
      new BoxGeometry(0.88, 0.88, 0.88),
      new MeshStandardMaterial({
        // 不额外开启普通 vertexColors；Three.js 会根据 instanceColor 自动走实例颜色分支，
        // 避免没有 color 顶点属性的 BoxGeometry 把最终颜色乘成黑色。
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
    // Raycaster 仍会检查包围球，即使关闭了视锥裁剪。动态矩阵不会自动重算包围球，
    // 因此使用覆盖整个动画范围的保守半径：中心最远距离 + 旋转立方体外接球 + 波动。
    const halfExtent = ((gridSize - 1) * INSTANCE_SPACING) / 2;
    mesh.boundingSphere = new Sphere(undefined, Math.sqrt(3) * (halfExtent + 0.44 * 1.055) + 0.14);

    return mesh;
  }, [gridSize, instanceCount, instances]);

  /**
   * primitive 的资源归调用方所有，R3F 不会自动销毁它。
   * 更换阵列规模和离开页面时必须同时释放几何、材质以及实例矩阵 / 颜色缓冲区，
   * 否则反复调节 4³～16³ 数量会留下此前分配的 GPU 资源。
   */
  useEffect((): (() => void) => (): void => {
    instancedMesh.geometry.dispose();
    instancedMesh.material.dispose();
    instancedMesh.dispose();
  }, [instancedMesh]);

  /**
   * 把当前 hover/选中状态写入实例颜色缓冲区。
   * 该函数既会被状态 effect 调用，也会被动画循环兜底调用，确保首次挂载时不丢初始化时机。
   */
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

  /**
   * 把实例状态写入 InstancedMesh.instanceColor。
   * setColorAt 只修改实例颜色缓冲区，最后的 needsUpdate 才会通知 GPU 上传新颜色。
   */
  useEffect(() => {
    /**
     * Canvas 内的 Three.js 对象可能在 React effect 之后才完成挂载。
     * 延迟到下一帧再读取 ref，避免首次 effect 读到 null 后就永远错过颜色初始化。
     */
    const frameId = window.requestAnimationFrame(() => {
      const mesh = meshRef.current;
      if (!mesh) return;

      updateInstanceColors(mesh);
    });

    return () => window.cancelAnimationFrame(frameId);
  }, [updateInstanceColors]);

  /**
   * 每帧只更新实例矩阵，不更新 React state。
   * InstancedMesh 会把所有矩阵放在一个 instanceMatrix 缓冲区中，最终仍然只需要一次批量绘制。
   */
  useEffect(() => {
    let frameId: number | null = null;

    const animate = (time: number): void => {
      const seconds = time / 1000;
      const mesh = meshRef.current;

      // 把 mesh 放进动画帧内读取，保证 R3F 异步完成对象挂载后仍能开始初始化。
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

  /** 记录鼠标当前命中的实例编号；没有 instanceId 时忽略该事件。 */
  const handlePointerMove = useCallback(
    (event: { instanceId?: number; stopPropagation: () => void }): void => {
      event.stopPropagation();
      if (event.instanceId !== undefined) {
        setHoveredInstanceId(event.instanceId);
      }
    },
    [],
  );

  /** 点击实例后保留选中颜色，再次点击同一实例可以取消选中。 */
  const handleInstanceClick = useCallback(
    (event: { instanceId?: number; delta: number; stopPropagation: () => void }): void => {
      event.stopPropagation();
      // 命中物体的 onClick 也可能来自相机拖动，移动超过 3 像素不算选择。
      if (event.delta > 3 || event.instanceId === undefined) return;

      setSelectedInstanceId((current) =>
        current === event.instanceId ? null : event.instanceId ?? null,
      );
    },
    [],
  );

  /** 恢复相机和实例选择，但保留用户当前设置的网格规模。 */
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
          // 相机创建后由 Canvas 内的 InstanceCamera 按阵列边长和画布比例自动取景。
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

        {/*
         * 一个 InstancedMesh 承载全部实例：
         * - InstancedMesh 构造器的 count 是实例数量；
         * - geometry 和 material 只创建一份，所有实例共享它们；
         * - setMatrixAt/setColorAt 分别写入每个实例的矩阵和颜色。
         * key 随 gridSize 变化，确保数量变化时重新创建正确大小的实例缓冲区。
         */}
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
          // 地面跟随阵列最低层下移，避免大尺寸阵列穿过地面。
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
                // 网格重建后实例索引会重新编号，因此边长变化时同步清除旧选择。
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
