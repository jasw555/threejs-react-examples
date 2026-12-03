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
  name: string;
  basePath?: string;
  /** 只控制导航入口，路由仍可匹配。 */
  disabled?: boolean;
  toPath?: string;
}

type AppIndexRouteObject = IndexRouteObject & NavigationMetadata;

type AppNonIndexRouteObject = NonIndexRouteObject &
  NavigationMetadata & {
    children?: IRouterObject[];
  };

export type IRouterObject = AppIndexRouteObject | AppNonIndexRouteObject;

function isIndexRoute(item: IRouterObject): item is AppIndexRouteObject {
  return item.index === true;
}

export function generateRoutes(menus: IRouterObject[]): RouteObject[] {
  return menus.map((item): RouteObject => {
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

/** 这些路由通过示例目录访问。 */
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
