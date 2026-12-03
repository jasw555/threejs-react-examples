import { createHashRouter, Navigate, type RouteObject } from 'react-router-dom';
import { basicRouteList, generateRoutes, type IRouterObject, otherRouteList } from './routes';
import { Layout } from './lazy';
import NotFound from '@/pages/errors/NotFound';
import RouteError from '@/pages/errors/RouteError';

export function createAppRouteObjects(
  navigationRoutes: IRouterObject[] = basicRouteList,
  additionalRoutes: IRouterObject[] = otherRouteList
): RouteObject[] {
  // 禁用的导航项跳过首页选择，仍可按地址访问。
  const defaultRoute = navigationRoutes.find((route) => !route.disabled);
  const defaultPath = defaultRoute?.toPath ?? defaultRoute?.path;
  const businessRoutes = [...generateRoutes(navigationRoutes), ...generateRoutes(additionalRoutes)];

  return [
    {
      path: '/',
      errorElement: <RouteError />,
      children: [
        {
          index: true,
          element: defaultPath ? <Navigate to={defaultPath} replace /> : <NotFound />,
        },
        {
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

export const router = createHashRouter(appRouteObjects);
