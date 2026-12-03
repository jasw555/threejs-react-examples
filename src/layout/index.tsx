/**
 * 全局页面布局。
 *
 * 左侧导航在所有业务路由之间保持不变，右侧 main 通过 Outlet 渲染当前匹配的页面。
 * 示例页面只需关注自己的 WebGL 场景，不必重复实现导航和外层尺寸布局。
 */
import { Outlet } from "react-router-dom";
import { Suspense } from "react";
import styles from "./index.module.scss";
import NavigationBar from "./NavigationBar";

function Layout(): React.JSX.Element {
  return (
    // relative/absolute 定位等页面级规则由 index.module.scss 统一控制。
    <div className={styles.container} id="global-layout-container" data-transparent-interactive="true">
      {/* nav 是语义化导航区域；具体菜单项由路由配置驱动。 */}
      <nav aria-label="WebGL 示例导航">
        <NavigationBar />
      </nav>

      {/* Outlet 会被 React Router 替换为当前业务路由对应的 element。 */}
      <main>
        <Suspense fallback={<div className={styles.loading} role="status">正在加载示例…</div>}>
          <Outlet />
        </Suspense>
      </main>
    </div>
  );
}

export default Layout;
