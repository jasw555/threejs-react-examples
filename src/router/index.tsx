/**
 * 路由树组装模块。
 *
 * 这里把根跳转、全局 Layout、业务页面和 404/错误边界组织成一棵稳定的树，
 * 同时导出纯函数 createAppRouteObjects，便于后续测试或按权限生成不同路由集合。
 */
import { createHashRouter, Navigate, type RouteObject } from 'react-router-dom';
import { basicRouteList, generateRoutes, type IRouterObject, otherRouteList } from './routes';
import { Layout } from './lazy';
import NotFound from '@/pages/errors/NotFound';
import RouteError from '@/pages/errors/RouteError';

/**
 * 创建 Hash 路由，把客户端路径放在 `#` 后，静态服务器无需为深层地址配置 history fallback。
 */
export function createAppRouteObjects(
  navigationRoutes: IRouterObject[] = basicRouteList,
  additionalRoutes: IRouterObject[] = otherRouteList
): RouteObject[] {
  // disabled 只表示导航不可点击，不是权限控制；默认页跳过它，但 generateRoutes 仍保留对应路由，使业务可以通过 loader 等标准机制实现真正的鉴权。
  const defaultRoute = navigationRoutes.find((route) => !route.disabled);
  const defaultPath = defaultRoute?.toPath ?? defaultRoute?.path;
  const businessRoutes = [...generateRoutes(navigationRoutes), ...generateRoutes(additionalRoutes)];

  return [
    {
      path: '/',
      errorElement: <RouteError />,
      children: [
        // 首页跳转与 404 都是 Layout 的同级分支，不会继承业务导航和大屏缩放容器。
        // replace 避免把无内容的根地址留在返回历史中；空列表则显示可恢复的 NotFound。
        {
          index: true,
          element: defaultPath ? <Navigate to={defaultPath} replace /> : <NotFound />,
        },
        {
          // 无 path 的布局路由只包裹真正匹配到的业务页面。
          // 未知地址会继续与下方通配分支匹配，不会先渲染 Layout。
          element: <Layout />,
          children: businessRoutes,
        },
        {
          path: '*',
          element: <NotFound />,
        },
      ],
    },
  ];
}

export const appRouteObjects = createAppRouteObjects();

// 应用实际使用的路由实例；App 通过 RouterProvider 将它注入 React 上下文。
export const router = createHashRouter(appRouteObjects);
