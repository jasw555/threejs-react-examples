import { lazy } from "react";
import type { ExperimentProps } from "../types";
import { SkinningExample } from "./SkinningExample";
import { DragExample } from "./DragExample";
import { DecalsExample } from "./DecalsExample";
import { ReflectorExample } from "./ReflectorExample";
import { MultiViewExample } from "./MultiViewExample";

// 命中看房路由时才加载公寓几何、导航和相机；加载状态交由外层 Suspense 统一处理。
const HouseTourExample = lazy(() => import("../../house-tour").then((module) => ({ default: module.HouseTourExample })));

export function ExtendedExample({ id, onReset }: ExperimentProps): React.JSX.Element {
  // 分派只决定组件类型，各组件自己持有交互状态；onReset 交回页面入口统一重新挂载。
  switch (id) {
    case "skinning": return <SkinningExample onReset={onReset} />;
    case "drag-controls": return <DragExample onReset={onReset} />;
    case "decals": return <DecalsExample onReset={onReset} />;
    case "reflector": return <ReflectorExample onReset={onReset} />;
    case "multi-view": return <MultiViewExample onReset={onReset} />;
    case "house-tour": return <HouseTourExample onReset={onReset} />;
    default: throw new Error(`未实现的 Three.js 示例：${id}`);
  }
}
