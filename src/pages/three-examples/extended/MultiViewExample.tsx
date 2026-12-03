import { useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { Group, OrthographicCamera, PerspectiveCamera, Vector4 } from "three";
import { ExampleLayout } from "../ExampleLayout";
import { SceneCanvas } from "../SceneCanvas";
import { NumberControl, ToggleControl } from "../controls";
import type { ExamplePageProps } from "../types";
import styles from "./MultiViewExample.module.scss";
import { advanceRotation } from "./math";

function MultipleViews({ angle, animate }: { angle: number; animate: boolean }): React.JSX.Element {
  const object = useRef<Group>(null);
  const rotationPhase = useRef(0);
  const cameras = useMemo(() => {
    // 俯视相机朝 -Y，看向方向不能与 up 平行；把 up 改成 -Z 以获得稳定的平面朝向。
    const perspective = new PerspectiveCamera(45, 1, 0.1, 100); perspective.position.set(7, 6, 9); perspective.lookAt(0, 0, 0);
    const top = new OrthographicCamera(-5, 5, 5, -5, 0.1, 100); top.position.set(0, 12, 0); top.up.set(0, 0, -1); top.lookAt(0, 0, 0);
    const side = new OrthographicCamera(-5, 5, 5, -5, 0.1, 100); side.position.set(12, 0, 0); side.lookAt(0, 0, 0);
    return [perspective, top, side];
  }, []);
  const saved = useMemo(() => ({ viewport: new Vector4(), scissor: new Vector4() }), []);
  // 正优先级接管 R3F 自动渲染；一个 frame 中手动把同一个 Scene 绘制三次。
  useFrame(({ gl, scene, size }, delta: number): void => {
    // 独立累计自动旋转相位，开启/关闭时保持当前朝向，不把页面已运行的总时间算进新动作。
    rotationPhase.current = advanceRotation(rotationPhase.current, delta, 0.3, animate);
    if (object.current) object.current.rotation.y = angle * Math.PI / 180 + rotationPhase.current;
    const wasScissor = gl.getScissorTest(); gl.getViewport(saved.viewport); gl.getScissor(saved.scissor);
    const left = Math.round(size.width * 0.6), half = Math.round(size.height / 2);
    // WebGL viewport 的原点在左下角，CSS 标签原点在左上角；窄屏分区需同时与样式对应。
    const boxes = size.width < 600
      ? [[0, half + 1, size.width, size.height - half - 1], [0, 0, Math.floor(size.width / 2) - 1, half - 1], [Math.floor(size.width / 2) + 1, 0, Math.ceil(size.width / 2) - 1, half - 1]]
      : [[0, 0, left, size.height], [left + 2, half + 1, size.width - left - 2, size.height - half - 1], [left + 2, 0, size.width - left - 2, half - 1]];
    try {
      // viewport 决定投影映射区域，scissor 防止某视图 clear/render 擦掉其他视图。
      gl.setScissorTest(false); gl.clear(); gl.setScissorTest(true);
      cameras.forEach((camera, index): void => {
        const [x, y, width, height] = boxes[index];
        if (width <= 0 || height <= 0) return;
        const aspect = width / height;
        if (camera instanceof PerspectiveCamera) camera.aspect = aspect;
        else { camera.left = -4.5 * aspect; camera.right = 4.5 * aspect; camera.top = 4.5; camera.bottom = -4.5; }
        camera.updateProjectionMatrix(); gl.setViewport(x, y, width, height); gl.setScissor(x, y, width, height); gl.render(scene, camera);
      });
    } finally { gl.setViewport(saved.viewport); gl.setScissor(saved.scissor); gl.setScissorTest(wasScissor); }
    // 即使渲染抛错也恢复原区域，避免之后的重置/其他场景沿用残留的裁剪矩形。
  }, 1);
  return <><group ref={object}><mesh position={[-1.2, 0, 0]}><boxGeometry args={[1.2, 3, 1.5]} /><meshStandardMaterial color="#56d9c9" /></mesh><mesh position={[0.8, -0.3, 0.6]}><sphereGeometry args={[1, 32, 20]} /><meshStandardMaterial color="#ffbb75" /></mesh><mesh position={[0.8, 0.3, -1.5]}><coneGeometry args={[0.8, 2, 24]} /><meshStandardMaterial color="#a899fc" /></mesh></group><axesHelper args={[4]} /><gridHelper position={[0, -1.55, 0]} args={[10, 10, "#2b5668", "#173547"]} /></>;
}

export function MultiViewExample({ onReset }: ExamplePageProps): React.JSX.Element {
  const [angle, setAngle] = useState(0), [animate, setAnimate] = useState(false);
  return <ExampleLayout id="multi-view" onReset={onReset} status="按标签查看透视、俯视和侧视。三个相机共享同一场景与画布，使用 viewport / scissor 分区渲染；窄画布自动切为上下分区。" controls={<><NumberControl label="共享模型旋转" value={angle} min={-180} max={180} step={1} unit="°" onChange={setAngle} /><ToggleControl label="自动旋转" checked={animate} onChange={setAnimate} /></>}><div className={styles.canvasWrapper}><SceneCanvas orbit={false}><MultipleViews angle={angle} animate={animate} /></SceneCanvas><span className={`${styles.viewLabel} ${styles.perspective}`}>透视</span><span className={`${styles.viewLabel} ${styles.top}`}>俯视</span><span className={`${styles.viewLabel} ${styles.side}`}>侧视</span></div></ExampleLayout>;
}
