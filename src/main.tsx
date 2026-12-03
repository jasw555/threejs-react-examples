/**
 * 浏览器端启动入口。
 *
 * 这里只负责三件事：加载全局样式、找到 index.html 中的挂载节点、创建 React 根节点。
 * 具体路由和页面实现分别由 App 与 router 模块负责，保持入口文件足够简单。
 */
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.scss";
import App from "./App.tsx";

// index.html 与本入口之间的约定：body 中必须存在 id 为 root 的容器。
// 非空断言表示这是应用启动的固定前置条件，若被破坏应尽早在开发阶段暴露错误。
createRoot(document.getElementById("root")!).render(
  // StrictMode 会在开发环境额外检查副作用和生命周期代码，生产构建不会重复执行。
  <StrictMode>
    <App />
  </StrictMode>,
);
