/**
 * Vite 构建配置。
 *
 * 除 React 插件外，这里集中定义静态部署基路径、源码别名和 CSS Module 命名规则，
 * 页面代码因此可以使用统一的 @/xxx 导入路径，并在根路径或子路径部署时正常加载资源。
 */
import { defineConfig, normalizePath } from "vite";
import react from "@vitejs/plugin-react";
import { viteStaticCopy } from "vite-plugin-static-copy";
import path from "path";

// import.meta.dirname 是当前配置文件所在目录；别名最终指向项目的 src 目录。
const sourceDirectory = path.join(import.meta.dirname, "src");

export default defineConfig({
  // React 插件负责 JSX 转换、Fast Refresh 和开发期错误提示。
  plugins: [react(), viteStaticCopy({
    targets: ["Workers", "Assets", "Widgets", "ThirdParty"].map((directory: string) => ({
      src: normalizePath(path.join(import.meta.dirname, "node_modules/cesium/Build/Cesium", directory)),
      dest: "cesium",
      rename: { stripBase: 4 },
    })),
  })],
  // 使用相对基路径，构建产物可以放在任意静态服务器子目录中。
  base: "./",
  server: {
    // 监听所有网络接口，允许通过局域网 IP（如 192.168.2.162）访问。
    host: "0.0.0.0",
    port: 5176,
  },
  resolve: {
    alias: {
      // 例如 @/pages/map 会解析到 src/pages/map，减少跨层级相对路径。
      "@": sourceDirectory,
    },
  },
  css: {
    modules: {
      // 允许在 JS/TSX 中使用 styles.foo，而不是 styles["foo-bar"]。
      localsConvention: "camelCase",
      // 生成带文件名、类名和哈希的局部类名，便于调试且避免全局冲突。
      generateScopedName: "[name]_[local]_[hash:base64:5]",
    },
  },
});
