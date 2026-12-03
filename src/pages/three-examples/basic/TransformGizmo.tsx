import { useEffect, useMemo } from "react";
import { useThree } from "@react-three/fiber";
import type { Object3D } from "three";
import { TransformControls, type TransformControlsMode } from "three/addons/controls/TransformControls.js";
import { bindTransformCancellation } from "./transformLifecycle";

export interface TransformGizmoProps {
  object: Object3D;
  mode: TransformControlsMode;
  local: boolean;
  snap: boolean;
  onObjectChange: () => void;
}

/** 使用当前 Three.js 原生控制器，并在卸载时解绑 DOM 事件与释放辅助网格。 */
export function TransformGizmo({ object, mode, local, snap, onObjectChange }: TransformGizmoProps): React.JSX.Element {
  const camera = useThree((state) => state.camera);
  const gl = useThree((state) => state.gl);
  const orbit = useThree((state) => state.controls);
  const invalidate = useThree((state) => state.invalidate);
  // 构造时不连接 DOM，避免开发模式重复渲染留下未挂载控制器的事件监听。
  const control = useMemo((): TransformControls => new TransformControls(camera), [camera]);

  useEffect((): (() => void) => {
    const previousTouchAction = gl.domElement.style.touchAction;
    const onChange = (): void => invalidate();
    control.connect(gl.domElement);
    control.attach(object);
    control.addEventListener("change", onChange);
    const removeCancellation = bindTransformCancellation(control, gl.domElement, window, (): void => {
      control.disconnect();
      control.connect(gl.domElement);
    });
    return (): void => {
      // 先结束任何未完成的拖拽，再释放 helper 和 DOM 监听；StrictMode 重放也不会遗留禁用状态。
      removeCancellation();
      control.removeEventListener("change", onChange);
      control.detach();
      control.dispose();
      gl.domElement.style.touchAction = previousTouchAction;
    };
  }, [control, gl, invalidate, object]);

  useEffect((): (() => void) | undefined => {
    // 保存进入编辑前的状态；结束拖动或卸载时恢复原值，不假定相机控制最初一定开启。
    if (!orbit || !("enabled" in orbit) || typeof orbit.enabled !== "boolean") return;
    const previousEnabled = orbit.enabled;
    const onDrag = (event: { value: unknown }): void => {
      orbit.enabled = event.value === true ? false : previousEnabled;
    };
    control.addEventListener("dragging-changed", onDrag);
    return (): void => {
      control.removeEventListener("dragging-changed", onDrag);
      orbit.enabled = previousEnabled;
    };
  }, [control, orbit]);

  useEffect((): (() => void) => {
    // 读数回调随 React 状态更新而变化，但仅替换事件订阅，不能重连/attach，否则会中断手柄拖动。
    control.addEventListener("objectChange", onObjectChange);
    return (): void => control.removeEventListener("objectChange", onObjectChange);
  }, [control, onObjectChange]);

  useEffect((): void => {
    // 面板角度为度，Three.js 旋转吸附接受弧度；null 明确关闭吸附，保留连续编辑。
    control.setMode(mode);
    control.setSpace(local ? "local" : "world");
    control.setTranslationSnap(snap ? 0.5 : null);
    control.setRotationSnap(snap ? Math.PI / 12 : null);
    control.setScaleSnap(snap ? 0.25 : null);
  }, [control, local, mode, snap]);

  return <primitive object={control.getHelper()} dispose={null} />;
}
