import { lazy } from "react";

export const Layout = lazy(() => import("@/layout"));
export const Map = lazy(() => import("@/pages/map"));
export const VrHouse = lazy(() => import("@/pages/vr-house"));
export const Panorama = lazy(() => import("@/pages/panorama"));
export const OrbitControls = lazy(() => import("@/pages/orbit-controls"));
export const Postprocessing = lazy(() => import("@/pages/postprocessing"));
export const Instancing = lazy(() => import("@/pages/instancing"));
export const Physics = lazy(() => import("@/pages/physics"));
export const Shader = lazy(() => import("@/pages/shader"));
export const CesiumExamples = lazy(() => import("@/pages/cesium"));
export const ThreeExamples = lazy(() => import("@/pages/three-examples"));
