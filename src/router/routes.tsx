/**
 * 应用路由数据源。
 *
 * 该文件同时描述 React Router 需要的匹配信息和左侧导航需要的展示信息，
 * generateRoutes 会在真正创建路由树前剥离仅供导航使用的字段。
 */
import {
  Navigate,
  type IndexRouteObject,
  type NonIndexRouteObject,
  type RouteObject,
} from "react-router-dom";
import {
  CesiumExamples,
  ThreeExamples,
  Instancing,
  Map,
  Panorama,
  Physics,
  OrbitControls,
  Postprocessing,
  Shader,
  VrHouse,
} from "./lazy";

interface NavigationMetadata {
  /** 导航栏展示名称，不参与 React Router 的路径匹配。 */
  name: string;
  /** 导航栏判断激活态时比较的首级路径。 */
  basePath?: string;
  /** 仅控制导航交互；不会自动阻止直接输入 URL 访问路由。 */
  disabled?: boolean;
  /** 点击父级或进入默认页时使用的目标路径。 */
  toPath?: string;
}

type AppIndexRouteObject = IndexRouteObject & NavigationMetadata;

type AppNonIndexRouteObject = NonIndexRouteObject &
  NavigationMetadata & {
    /** 保持同一份导航配置与嵌套路由结构同步。 */
    children?: IRouterObject[];
  };

/** 保留 React Router 的 index/non-index 判别关系，防止索引路由错误携带 children。 */
export type IRouterObject = AppIndexRouteObject | AppNonIndexRouteObject;

/**
 * 将面向导航展示的配置投影为 React Router 可识别的路由树。
 *
 * 这里采用“只剥离导航字段”的白名单策略，而不是重新拼装 RouteObject：这样 loader、
 * action、errorElement、handle、lazy、shouldRevalidate 等 React Router 字段会原样透传，
 * 升级 Router 或宿主业务新增数据路由能力时不会被模板静默丢弃。
 */
function isIndexRoute(item: IRouterObject): item is AppIndexRouteObject {
  return item.index === true;
}

export function generateRoutes(menus: IRouterObject[]): RouteObject[] {
  return menus.map((item): RouteObject => {
    // IndexRouteObject 与 NonIndexRouteObject 是判别联合。用显式 type guard 收窄，
    // 避免递归联合类型上隐式 narrowing 失效导致 rest 对象同时携带 index 与 children。
    if (isIndexRoute(item)) {
      const { name, basePath, disabled, toPath, ...route } = item;
      void name;
      void basePath;
      void disabled;
      void toPath;

      return route;
    }

    const { name, basePath, disabled, toPath, children, ...route } = item;
    void name;
    void basePath;
    void disabled;
    void toPath;

    return {
      ...route,
      children: children ? generateRoutes(children) : undefined,
    };
  });
}

/**
 * 基础路由列表，包含所有页面的导航栏展示名称、匹配路径、首级路径、元素和默认跳转路径。
 */
export const basicRouteList: IRouterObject[] = [
  {
    name: "轨道控制器",
    path: "orbit-controls",
    basePath: "orbit-controls",
    element: <OrbitControls />,
    toPath: "orbit-controls",
  },
  {
    name: "三维地图",
    path: "map",
    basePath: "map",
    element: <Map />,
    toPath: "map",
  },
  {
    name: "全景图",
    path: "panorama",
    basePath: "panorama",
    element: <Panorama />,
    toPath: "panorama",
  },
  {
    name: "VR看房",
    path: "vr-house",
    basePath: "vr-house",
    element: <VrHouse />,
    toPath: "vr-house",
  },
  {
    name: "后处理",
    path: "postprocessing",
    basePath: "postprocessing",
    element: <Postprocessing />,
    toPath: "postprocessing",
  },
  {
    name: "实例化",
    path: "instancing",
    basePath: "instancing",
    element: <Instancing />,
    toPath: "instancing",
  },
  {
    name: "物理世界",
    path: "physics",
    basePath: "physics",
    element: <Physics />,
    toPath: "physics",
  },
  {
    name: "着色器",
    path: "shader",
    basePath: "shader",
    element: <Shader />,
    toPath: "shader",
  },
];

/**
 * 仅注册、不出现在主导航中的页面放在这里，避免复制另一套路由声明。
 */
export const otherRouteList: IRouterObject[] = [
  {
    name: "Three.js 典型示例",
    path: "three/:exampleId",
    element: <ThreeExamples />,
  },
  {
    name: "Cesium 默认示例",
    path: "cesium",
    element: <Navigate to="/cesium/globe" replace />,
  },
  {
    name: "Cesium 示例",
    path: "cesium/:exampleId",
    element: <CesiumExamples />,
  },
];
