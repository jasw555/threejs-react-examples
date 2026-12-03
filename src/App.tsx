/**
 * 应用根组件。
 *
 * 页面路由采用 React.lazy 动态加载，因此首次进入某个示例页面时可能需要等待
 * 对应的分包下载；Suspense 负责在这段时间内提供统一的加载反馈。
 */
import { Suspense } from "react";
import { RouterProvider } from "react-router-dom";
import { router } from "./router";

function App() {
  return (
    // 路由级懒加载的统一兜底界面，避免异步分包尚未完成时出现空白页面。
    <Suspense
      fallback={
        <div className="loading" role="status" aria-live="polite">
          正在加载应用…
        </div>
      }
    >
      {/* RouterProvider 读取 router 中的路由树，并负责地址变化后的页面切换。 */}
      <RouterProvider router={router} />
    </Suspense>
  );
}

export default App;
