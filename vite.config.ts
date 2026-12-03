import { defineConfig, normalizePath } from "vite";
import react from "@vitejs/plugin-react";
import { viteStaticCopy } from "vite-plugin-static-copy";
import path from "path";

const sourceDirectory = path.join(import.meta.dirname, "src");

export default defineConfig({
  // Cesium 按 URL 加载 Worker、底图和控件资源。
  plugins: [react(), viteStaticCopy({
    targets: ["Workers", "Assets", "Widgets", "ThirdParty"].map((directory: string) => ({
      src: normalizePath(path.join(import.meta.dirname, "node_modules/cesium/Build/Cesium", directory)),
      dest: "cesium",
      rename: { stripBase: 4 },
    })),
  })],
  // 相对路径兼容仓库子目录。
  base: "./",
  server: {
    host: "0.0.0.0",
    port: 5176,
  },
  resolve: {
    alias: {
      "@": sourceDirectory,
    },
  },
  css: {
    modules: {
      localsConvention: "camelCase",
      generateScopedName: "[name]_[local]_[hash:base64:5]",
    },
  },
});
