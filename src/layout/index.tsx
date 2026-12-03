import { Outlet } from "react-router-dom";
import { Suspense } from "react";
import styles from "./index.module.scss";
import NavigationBar from "./NavigationBar";

function Layout(): React.JSX.Element {
  return (
    <div className={styles.container} id="global-layout-container" data-transparent-interactive="true">
      <nav aria-label="WebGL 示例导航">
        <NavigationBar />
      </nav>

      <main>
        <Suspense fallback={<div className={styles.loading} role="status">正在加载示例…</div>}>
          <Outlet />
        </Suspense>
      </main>
    </div>
  );
}

export default Layout;
