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

type IOrbitControlsApi = IResettableControls;

function OrbitControls(): React.JSX.Element {
  const controlsRef = useRef<IOrbitControlsApi | null>(null);

  const handleReset = useCallback((): void => {
    resetControls(controlsRef.current);
  }, []);

  return (
    <section className={styles.container} aria-label="OrbitControls 基础示例">
      <Canvas events={createCanvasEvents}
        className={styles.canvas}
        camera={{
          position: [5, 3.5, 6],
          fov: 50,
          near: 0.1,
          far: 100,
        }}
        dpr={DEFAULT_CANVAS_DPR}
        gl={DEFAULT_CANVAS_GL}
        onCreated={({ gl }) => {
          configureRenderer(gl);
        }}
        fallback={
          <div className={styles.canvasFallback} role="alert">
            当前浏览器无法创建 WebGL 画布，请尝试开启硬件加速。
          </div>
        }
      >
        <color attach="background" args={["#081321"]} />

        <ambientLight intensity={1.25} />

        <directionalLight
          position={[4, 6, 4]}
          intensity={3.2}
          color="#fff7e6"
        />

        <gridHelper
          args={[10, 10, "#31506a", "#1c3448"]}
          position={[0, 0, 0]}
        />

        <mesh position={[0, 0.85, 0]} rotation={[0.12, 0.35, 0.08]}>
          <boxGeometry args={[1.7, 1.7, 1.7]} />
          <meshStandardMaterial
            color="#63d5ff"
            roughness={0.28}
            metalness={0.12}
          />
        </mesh>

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
            // 等 Drei 应用 target 后再保存，重置时才能回到立方体中心。
            controls.saveState();
          }}
        />
      </Canvas>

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
