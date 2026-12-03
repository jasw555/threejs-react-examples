import { useEffect, useRef, type ComponentRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { Euler, MathUtils, Quaternion, Vector3 } from "three";
import { HOUSE_START, type HousePoint } from "./houseData";
import type { FloorClickGuard } from "./floorGesture";

export type HouseMode = "overview" | "walk";
/** 每次用户操作递增 id；同一条路径也能重新发起，重复的 React effect 则不会重放命令。 */
export type HouseCommand =
  | { id: number; type: "overview" }
  | { id: number; type: "stop" }
  | { id: number; type: "move"; path: HousePoint[]; lookAt?: HousePoint };

export interface HousePose { point: HousePoint; yaw: number }
export interface HouseCameraProps {
  mode: HouseMode;
  command: HouseCommand | null;
  speed: number;
  clickGuard: FloorClickGuard;
  onPose: (pose: HousePose) => void;
  onArrive: (point: HousePoint) => void;
  onStop: () => void;
}

interface Journey { points: HousePoint[]; lengths: number[]; distance: number; total: number; lookAt?: HousePoint }
interface ViewTransition { elapsed: number; from: Vector3; to: Vector3; fromRotation: Quaternion; toRotation: Quaternion }

const EYE_HEIGHT = 1.62;
const OVERVIEW_POSITION = new Vector3(11, 13, 13);
const UP = new Vector3(0, 1, 0);

/** Three.js 相机正前方是 -Z，Y 轴欧拉角为正时朝 -X 转，因此这里使用负的 x 差。 */
function headingBetween(from: HousePoint, to: HousePoint): number {
  return Math.atan2(from[0] - to[0], from[1] - to[1]);
}

/** 用累计弧长匀速沿路径行走，不把每段折线分配相同时间，避免短段走得慢、长段突然加速。 */
function createJourney(points: HousePoint[], lookAt?: HousePoint): Journey {
  const lengths = [0];
  for (let index = 1; index < points.length; index += 1) {
    lengths.push(lengths[index - 1] + Math.hypot(points[index][0] - points[index - 1][0], points[index][1] - points[index - 1][1]));
  }
  return { points, lengths, distance: 0, total: lengths[lengths.length - 1], lookAt };
}

/**
 * 总览使用 OrbitControls，室内使用固定眼高、自由转头和预先验证的地面路径。
 * 相机动画只改 Three.js 对象；onPose 的接收端自行节流 UI，避免每帧重渲染整套房屋。
 */
export function HouseCamera({ mode, command, speed, clickGuard, onPose, onArrive, onStop }: HouseCameraProps): React.JSX.Element {
  const { camera, gl, size } = useThree();
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null);
  const feet = useRef<HousePoint>(HOUSE_START);
  const angles = useRef({ yaw: 0, pitch: -0.27, targetYaw: 0, manual: false });
  const journey = useRef<Journey | null>(null);
  const transition = useRef<ViewTransition | null>(null);
  const appliedCommand = useRef(-1);
  const previousSize = useRef("");
  const lastMode = useRef<HouseMode>("overview");
  const rotation = useRef(new Euler(0, 0, 0, "YXZ"));

  useEffect((): void => {
    // command id 的去重负责 StrictMode 重跑，尺寸变化单独判断，避免窗口变窄后沿用旧取景。
    const sizeKey = `${size.width}:${size.height}`;
    const resizedOverview = mode === "overview" && previousSize.current !== sizeKey;
    previousSize.current = sizeKey;
    if (!command || (appliedCommand.current === command.id && !resizedOverview)) return;
    appliedCommand.current = command.id;
    journey.current = null;
    if (command.type === "stop") {
      // 入室过渡中停止时直接落回保存的安全站位，不让相机停在屋顶或外墙中。
      transition.current = null;
      return;
    }

    if (controls.current) controls.current.enabled = false;
    let destination: Vector3;
    let orientation: Quaternion;
    if (command.type === "overview") {
      // 窄画布下退远一些，保持 10×8 米户型完整；不改变已经保存的室内站位。
      const scale = MathUtils.clamp(size.height / Math.max(1, size.width) * 0.95, 0.68, 48 / OVERVIEW_POSITION.length());
      destination = OVERVIEW_POSITION.clone().multiplyScalar(scale);
      const previousPosition = camera.position.clone();
      const previousRotation = camera.quaternion.clone();
      camera.position.copy(destination);
      camera.lookAt(0, 0, 0);
      orientation = camera.quaternion.clone();
      camera.position.copy(previousPosition);
      camera.quaternion.copy(previousRotation);
    } else {
      journey.current = createJourney(command.path, command.lookAt);
      const first = command.path[0];
      const next = command.path[1] ?? command.lookAt ?? first;
      feet.current = first;
      angles.current.manual = false;
      angles.current.targetYaw = headingBetween(first, next);
      destination = new Vector3(first[0], EYE_HEIGHT, first[1]);
      orientation = new Quaternion().setFromEuler(new Euler(-0.27, angles.current.targetYaw, 0, "YXZ"));
      if (lastMode.current === "walk" && !transition.current) return;
      angles.current.yaw = angles.current.targetYaw;
      angles.current.pitch = -0.27;
    }
    transition.current = { elapsed: 0, from: camera.position.clone(), to: destination, fromRotation: camera.quaternion.clone(), toRotation: orientation };
    lastMode.current = command.type === "overview" ? "overview" : "walk";
  }, [camera, command, mode, size.width, size.height]);

  useEffect((): (() => void) => {
    const canvas = gl.domElement;
    let drag: { pointerId: number; x: number; y: number } | null = null;
    const down = (event: PointerEvent): void => {
      clickGuard.begin(event);
      // 入室镜头尚未落定时不建立拖拽，避免将过渡期间积累的指针位移突然应用到视角。
      if (mode === "walk" && !transition.current && event.button === 0) drag = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
    };
    const move = (event: PointerEvent): void => {
      // 总览和室内都追踪最远位移，即使当前不允许转头也不能把拖动误认为点击。
      clickGuard.move(event);
      if (!drag || drag.pointerId !== event.pointerId || transition.current) return;
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      drag.x = event.clientX; drag.y = event.clientY;
      if (Math.abs(dx) + Math.abs(dy) < 1) return;
      angles.current.yaw -= dx * 0.004;
      angles.current.pitch = MathUtils.clamp(angles.current.pitch - dy * 0.004, -1.05, 0.55);
      angles.current.targetYaw = angles.current.yaw;
      angles.current.manual = true;
    };
    const release = (event: PointerEvent): void => {
      clickGuard.end(event);
      if (drag?.pointerId === event.pointerId) drag = null;
    };
    const cancel = (): void => { clickGuard.cancel(); drag = null; };
    const keydown = (event: KeyboardEvent): void => {
      if (event.key === "Escape" && mode === "walk") { journey.current = null; onStop(); }
    };
    canvas.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("blur", cancel);
    window.addEventListener("keydown", keydown);
    return (): void => {
      // 不使用 pointer lock，用户始终可以直接点击导航、目标地面和其他界面控件。
      canvas.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("blur", cancel);
      window.removeEventListener("keydown", keydown);
      clickGuard.cancel();
    };
  }, [gl, mode, onStop, clickGuard]);

  useFrame((_state, frameDelta): void => {
    // 帧时长为秒；限制后台恢复后的单帧步长，不允许一次跨过整段通道。
    const delta = Math.min(frameDelta, 0.05);
    const view = transition.current;
    if (view) {
      if (controls.current) controls.current.enabled = false;
      view.elapsed += delta;
      const progress = Math.min(1, view.elapsed / 0.9);
      const eased = progress * progress * (3 - 2 * progress);
      camera.position.lerpVectors(view.from, view.to, eased);
      camera.quaternion.slerpQuaternions(view.fromRotation, view.toRotation, eased);
      if (progress === 1) {
        transition.current = null;
        if (mode === "overview" && controls.current) {
          controls.current.target.set(0, 0, 0);
          controls.current.update();
          controls.current.enabled = true;
        }
      }
      return;
    }
    if (mode !== "walk") return;
    const trip = journey.current;
    if (trip) {
      // distance 为累计米数。先定位当前线段，再在这条已经通过净空检查的线段内插值。
      // 曲线平滑可能侵入墙角，因此这里只平滑转头，不将安全折线替换成未经检查的曲线。
      trip.distance = Math.min(trip.total, trip.distance + delta * speed);
      let end = 1;
      while (end < trip.lengths.length - 1 && trip.lengths[end] < trip.distance) end += 1;
      const from = trip.points[Math.max(0, end - 1)];
      const to = trip.points[end] ?? from;
      const length = (trip.lengths[end] ?? 0) - trip.lengths[Math.max(0, end - 1)];
      const factor = length > 0 ? (trip.distance - trip.lengths[end - 1]) / length : 1;
      feet.current = [MathUtils.lerp(from[0], to[0], factor), MathUtils.lerp(from[1], to[1], factor)];
      if (!angles.current.manual && length > 0) angles.current.targetYaw = headingBetween(from, to);
      if (trip.distance >= trip.total) {
        journey.current = null;
        if (trip.lookAt && !angles.current.manual) angles.current.targetYaw = headingBetween(feet.current, trip.lookAt);
        onArrive(feet.current);
      }
    }
    const angle = angles.current;
    // 对角差先取最短方向，避免跨越 ±π 时为了转一个小角度绕完整一圈。
    const difference = Math.atan2(Math.sin(angle.targetYaw - angle.yaw), Math.cos(angle.targetYaw - angle.yaw));
    angle.yaw += difference * (1 - Math.exp(-delta * 7));
    camera.position.set(feet.current[0], EYE_HEIGHT, feet.current[1]);
    camera.up.copy(UP);
    camera.quaternion.setFromEuler(rotation.current.set(angle.pitch, angle.yaw, 0, "YXZ"));
    onPose({ point: feet.current, yaw: angle.yaw });
  });

  // 当前站位不受 OrbitControls 缩放影响；总览始终绕户型中心旋转。
  return <OrbitControls ref={controls} enabled={mode === "overview"} makeDefault target={[0, 0, 0]}
    enablePan={false} enableDamping dampingFactor={0.08} minDistance={10} maxDistance={48}
    minPolarAngle={0.05} maxPolarAngle={Math.PI * 0.46} />;
}
