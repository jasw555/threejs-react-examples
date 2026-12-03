/**
 * OrbitControls 入门示例页面。
 *
 * 这个页面刻意只保留一个立方体、一组基础灯光、一台透视相机和一个控制器，
 * 便于把 Canvas、场景对象、光照和相机交互之间的关系逐项对应起来。
 */
import { useCallback, useRef } from "react";
import { Canvas } from "@react-three/fiber";
import { OrbitControls as DreiOrbitControls } from "@react-three/drei";
import { DEFAULT_CANVAS_DPR, DEFAULT_CANVAS_GL } from "@/three/canvas";
import {
  type IResettableControls,
  resetControls,
} from "@/three/controls";
import { configureRenderer } from "@/three/renderer";
import { createCanvasEvents } from "@/three/createCanvasEvents";
import styles from "./index.module.scss";

/**
 * Drei 的 OrbitControls 会把 three-stdlib 的控制器实例通过 ref 暴露出来。
 * 这里只声明 Demo 需要的 reset 方法，避免把完整实例类型扩散到页面逻辑中。
 */
type IOrbitControlsApi = IResettableControls;

/**
 * 最小 OrbitControls 示例：
 * 1. Canvas 创建并管理 WebGLRenderer；
 * 2. camera 属性定义透视相机的初始位置；
 * 3. ambientLight 和 directionalLight 为立方体提供基础照明；
 * 4. OrbitControls 接管鼠标/触摸拖拽、缩放和相机环绕。
 *
 * 所有内容都保留在一个组件中，方便对照每个 Three.js 概念。
 */
function OrbitControls(): React.JSX.Element {
  // 通过 ref 保存控制器实例，底部“重置镜头”按钮可以调用它的 reset 方法。
  const controlsRef = useRef<IOrbitControlsApi | null>(null);

  /**
   * OrbitControls.reset 会恢复相机和 target 的初始状态。
   * 控制器没有挂载时安全忽略，避免按钮点击造成空引用错误。
  */
  const handleReset = useCallback((): void => {
    resetControls(controlsRef.current);
  }, []);

  return (
    <section className={styles.container} aria-label="OrbitControls 基础示例">
      {/*
       * Canvas 参数说明：
       * - className 让画布填满页面容器；
       * - dpr 使用 three/canvas 中的公共范围 1～1.75；
       * - gl 使用公共的抗锯齿、不透明背景和高性能 GPU 配置；
       * - fallback 在 WebGL 初始化失败时替换整个画布区域。
       */}
      <Canvas events={createCanvasEvents}
        className={styles.canvas}
        camera={{
          // 相机位置 [x, y, z]：从右前上方观察位于原点附近的立方体。
          position: [5, 3.5, 6],
          // 透视相机垂直视野角，单位是度；数值越大可看到的范围越宽。
          fov: 50,
          // 近裁剪面，距离小于此值的物体不会被绘制，避免相机贴近物体时产生深度问题。
          near: 0.1,
          // 远裁剪面，距离大于此值的物体不会被绘制；本 Demo 的网格和立方体都在范围内。
          far: 100,
        }}
        dpr={DEFAULT_CANVAS_DPR}
        gl={DEFAULT_CANVAS_GL}
        onCreated={({ gl }) => {
          // 公共 renderer 工具统一设置 sRGB 输出颜色空间，页面不再重复操作底层实例。
          configureRenderer(gl);
        }}
        fallback={
          <div className={styles.canvasFallback} role="alert">
            当前浏览器无法创建 WebGL 画布，请尝试开启硬件加速。
          </div>
        }
      >
        {/* 深色背景只负责衬托立方体，不属于场景中的实体光源。 */}
        <color attach="background" args={["#081321"]} />

        {/*
         * 环境光从所有方向均匀照亮物体，防止立方体背光面完全变黑。
         * intensity 是光照强度，没有 position，因为它本身没有方向。
         */}
        <ambientLight intensity={1.25} />

        {/*
         * 平行光模拟太阳光或摄影棚主光。
         * position 决定光线方向，intensity 决定照射强度，color 决定光线色温。
         */}
        <directionalLight
          position={[4, 6, 4]}
          intensity={3.2}
          color="#fff7e6"
        />

        {/*
         * 网格不是必需的 Three.js 对象，但能帮助观察立方体的高度、地面和相机旋转关系。
         * args 的顺序是 [网格总尺寸, 分格数量, 中心线颜色, 普通线颜色]；它不会影响灯光。
         */}
        <gridHelper
          args={[10, 10, "#31506a", "#1c3448"]}
          position={[0, 0, 0]}
        />

        {/*
         * 立方体由 mesh、boxGeometry 和 meshStandardMaterial 三部分组成：
         * - mesh 是承载位置、旋转和缩放的场景节点；
         * - position 是世界坐标 [x, y, z]，y=0.85 让立方体悬在网格上方；
         * - rotation 使用弧度 [x, y, z]，给出一个有层次的初始观察角度；
         * - boxGeometry args 是 [宽, 高, 深]，单位是世界单位；
         * - material 的 color 是基础颜色，roughness 控制粗糙度，metalness 控制金属感。
         */}
        <mesh position={[0, 0.85, 0]} rotation={[0.12, 0.35, 0.08]}>
          <boxGeometry args={[1.7, 1.7, 1.7]} />
          <meshStandardMaterial
            color="#63d5ff"
            roughness={0.28}
            metalness={0.12}
          />
        </mesh>

        {/*
         * Drei 的 OrbitControls 连接 Canvas 当前相机：
         * - enableDamping 让松开鼠标后的相机运动自然减速；
         * - enablePan 允许平移；
         * - enableZoom 允许滚轮或双指缩放；
         * - target 让相机围绕立方体略偏上的位置旋转。
         * - min/maxDistance 限制镜头远近，min/maxPolarAngle 限制上下翻转范围；
         * - dampingFactor 是阻尼强度，数值越大停止得越快；
         * - onUpdate 在 target 等属性应用完成后保存初始状态，确保 reset 能回到正确观察中心。
         */}
        <DreiOrbitControls
          ref={(instance) => {
            controlsRef.current = instance;
          }}
          makeDefault
          enableDamping
          dampingFactor={0.08}
          enablePan
          enableZoom
          minDistance={2.8}
          maxDistance={14}
          minPolarAngle={Math.PI * 0.12}
          maxPolarAngle={Math.PI * 0.86}
          target={[0, 0.75, 0]}
          onUpdate={(controls) => {
            // Drei 先创建控制器、再同步 target；此时保存状态才能连同目标点一起正确重置。
            controls.saveState();
          }}
        />
      </Canvas>

      {/* DOM 覆盖层不参与 WebGL 渲染，只负责给 Demo 提供可读的操作说明。 */}
      <div className={styles.overlay}>
        <div className={styles.introPanel}>
          <p className={styles.eyebrow}>THREE.JS BASICS / 01</p>
          <h1>OrbitControls</h1>
          <p className={styles.description}>
            一个立方体、一组灯光、一台透视相机，以及一个可以环绕观察的控制器。
          </p>
          <div className={styles.tags} aria-label="场景组成">
            <span>Cube</span>
            <span>Light</span>
            <span>Camera</span>
            <span>Controls</span>
          </div>
        </div>

        <div className={styles.helpPanel}>
          <p>拖拽：旋转镜头</p>
          <p>滚轮 / 双指：缩放</p>
          <p>右键 / 双指拖动：平移</p>
          <button
            type="button"
            className={styles.resetButton}
            onClick={handleReset}
          >
            <span aria-hidden="true">↺</span>
            <span>重置镜头</span>
          </button>
        </div>
      </div>
    </section>
  );
}

export default OrbitControls;
