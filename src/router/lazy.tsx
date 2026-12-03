/**
 * 路由页面的懒加载声明。
 *
 * 每个页面对应一个动态 import，Vite 会据此生成独立分包；用户进入地图、全景图等
 * 页面时才下载相应的 Three.js 场景代码，避免首页一次性解析所有示例。
 */
import { lazy } from "react";

// 动态 import 为构建器提供路由级分包边界；页面代码只在首次匹配时按需下载和解析。
// 单独成文件，避免与路由配置（非组件导出）混在一起触发 react-refresh/only-export-components。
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
