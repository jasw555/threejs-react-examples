# WebGL 示例

31 个 Three.js 示例和 50 个 CesiumJS 示例，用 React 和 TypeScript 编写。在左侧切换引擎，可以按分类浏览，也可以直接搜索示例名称。[在线演示](https://jasw555.github.io/threejs-react-examples/)

## 本地运行

使用 Node.js 22.18 或更高版本、pnpm 11 和支持 WebGL2 的浏览器。

```sh
pnpm install
pnpm dev
```

默认开发地址为 `http://localhost:5176/`。每个示例都有独立的链接，复制浏览器地址即可分享当前页面。

## 示例入口

| 示例 | 可以试什么 |
| --- | --- |
| [三维地图](https://jasw555.github.io/threejs-react-examples/#/map) | 点击省份让它升起，再点城市标记查看设备数量。 |
| [全局看房](https://jasw555.github.io/threejs-react-examples/#/three/house-tour) | 在户型图上选一个房间，相机会绕开家具走过去。 |
| [迁徙飞线](https://jasw555.github.io/threejs-react-examples/#/cesium/flylines) | 从武汉出发的五条航线共用一组速度和尾长控件。 |
| [地形剖面](https://jasw555.github.io/threejs-react-examples/#/cesium/terrain-profile) | 沿山地剖线查看采样点，在图表上读出距离和高程。 |

## 源码目录

- Three.js 页面在 `src/pages/`，画布事件与纹理工具在 `src/three/`。[示例名称与访问路径](src/three/examples.ts)
- Cesium 场景在 `src/cesium/scenes/`，由 `setupExample.ts` 按示例 ID 加载。[示例目录](src/cesium/examples.ts) · [场景入口](src/cesium/setupExample.ts)
- `public/` 保存地图、全景照片和建筑模型。重新生成示例 GLB 和 3D Tiles 入口可运行 `node scripts/generateCesiumAssets.mjs`。
- `tests/` 包含示例目录、几何计算、交互和资源释放的测试。

## 数据与量测

默认地球使用随 Cesium 分发的 Natural Earth II 底图，可免 Token 浏览。OpenStreetMap、NASA GIBS 影像和 GeoSolutions WFS 在点击对应的加载按钮后联网。示例中的山地、城区和设备指标由本地数据生成。

距离沿 WGS84 椭球计算。面积是局部切平面上的投影面积，适合顶点跨度在 100 km 以内、边线无交叉的多边形。地形通视沿视线离散采样，两次采样之间的窄障碍可能漏过。

Cesium 示例的分类参考了 KQ WebGL，星港夜景参考了《数字城市 2.0》。[KQ 示例目录](https://support.kqgeo.com:18700/#/webgl/examples) · [数字城市 2.0](https://support.kqgeo.com:18700/examples/webgl/9_0_1digitalCity2.html)

## 检查与构建

`pnpm lint` 检查代码，`pnpm type-check` 检查类型，`pnpm test` 运行测试。用 `pnpm build` 构建，再用 `pnpm preview` 预览。静态部署时复制完整的 `dist/`，其中 `cesium/` 包含地球底图和 Web Worker。
