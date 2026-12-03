# WebGL 示例

[在线演示](https://jasw555.github.io/threejs-react-examples/)

基于 React、TypeScript 和 Vite 的三维示例项目，包含 **31 个 Three.js 示例和 50 个 Cesium 示例**。左侧导航支持引擎切换、按分类浏览和搜索；当前引擎及示例由 URL 决定，刷新、分享链接和浏览器后退均使用同一路由状态。

Cesium 目录参考 [KQ WebGL 示例站](https://support.kqgeo.com:18700/#/webgl/examples) 的分类与交互主题。参考站有 399 项目录，当前项目实现其中相关主题的 50 个原生 CesiumJS 示例；范围不包含 KQ 专有 API、私有服务或参考站全部示例。数字孪生的夜景视觉参考[数字城市 2.0（9_0_1digitalCity2）](https://support.kqgeo.com:18700/examples/webgl/9_0_1digitalCity2.html)，使用本项目独立生成的城区与效果。

## 环境与启动

使用 **Node.js 22.18 或更高版本**与 pnpm。测试通过 Node.js 的 TypeScript 类型剥离能力运行；浏览器需支持 WebGL2。

```sh
pnpm install
pnpm dev
```

开发地址默认是 `http://localhost:5176/`（见 `vite.config.ts`），端口被占用时以 Vite 输出为准。首页进入轨道控制器；点击 Cesium 切换至地球初始化，也可直接访问 `http://localhost:5176/#/cesium/globe`。

| 命令 | 用途 |
| --- | --- |
| `pnpm install` | 按锁文件安装项目依赖 |
| `pnpm dev` | 启动开发服务器 |
| `pnpm type-check` | 执行 TypeScript 项目类型检查 |
| `pnpm test` | 使用 Node.js test runner 运行 `tests/*.test.ts` |
| `pnpm lint` | 执行 Oxlint 检查 |
| `pnpm build` | 先检查类型，再生成生产静态文件 |
| `pnpm preview` | 本地预览已经生成的生产文件 |

提交改动前建议依次执行 `pnpm type-check`、`pnpm test`、`pnpm lint` 和 `pnpm build`。命令检查不能替代浏览器中的 WebGL 渲染与交互验证；新增场景还应检查画布渲染、控制器、重置、切换和资源释放。

## 项目结构

```text
src/
  main.tsx、App.tsx  应用挂载与路由入口
  router/           路由定义与页面懒加载
  layout/           页面框架、示例搜索与导航
  pages/            各示例的页面、控件与局部样式
  three/            Three.js 示例目录、画布事件、渲染与纹理工具
  cesium/           Cesium 示例目录、Viewer、场景与地理计算
public/             地图、全景图片、本地模型等静态资源
scripts/            本地演示模型生成脚本
tests/              示例目录、数据、交互与资源生命周期测试
```

## 代码阅读与维护

关键实现已补充中文注释，重点说明设计原因、坐标单位、资源归属、异步取消和恢复顺序。建议按以下入口阅读，再进入具体场景：

| 阅读入口 | 重点内容 |
| --- | --- |
| `src/layout/NavigationBar/navigation.ts`、`src/router/` | 引擎判定、异常 URL、Hash 路由及懒加载边界 |
| `src/pages/cesium/index.tsx`、`src/cesium/types.ts` | React 与 Viewer 的职责、ExampleSession 契约、StrictMode、错误显示与清理顺序 |
| `src/pages/three-examples/SceneCanvas.tsx`、`basic/`、`advanced/`、`extended/` | 场景生命周期、拾取和拖拽、材质重编译、几何变形、FBO 与相机控制 |
| `src/three/createCanvasEvents.ts` | 快速切页时的异步初始化竞态、事件源后备连接、脱离 DOM 后的渲染停止与卸载 |
| `src/pages/house-tour/houseData.ts`、`navigation.ts`、`HouseCamera.tsx` | 共享户型数据、人体净空、A* 寻路、路径平滑和相机连续移动 |
| `src/pages/house-tour/floorGesture.ts`、`three-examples/basic/transformLifecycle.ts` | 完整指针手势、拖动后回到起点、取消/失焦、捕获释放和相机恢复 |
| `src/pages/map/mapGeoJson.ts` | 未知 JSON 的坐标校验、退化环判断、外轮廓和孔洞关系 |
| `src/three/texture.ts`、`src/pages/instancing/` | 纹理采样、解码资源释放、primitive 的手动销毁、动态包围球与自动取景 |
| `src/cesium/dataRequests.ts`、`dataClock.ts`、`scenes/data*.ts` | 请求代次、取消后立即重试、迟到响应隔离、数据源和时钟恢复 |
| `src/cesium/terrainData.ts`、`measurements.ts`、`flylineMath.ts`、`orbitMath.ts` | 合成地形、测地量测、飞线插值、时间积分和轨道计算的输入边界 |
| `src/cesium/scenes/digitalCity*.ts`、`spatialEffects.ts` | Shader 坐标、动态材质、事件监听和 Viewer 状态恢复 |

维护时需保留以下约束：

- **资源谁创建谁释放。** R3F 声明式网格通常由框架清理，`primitive`、手工纹理、反射缓冲、Cesium 外挂材质和事件监听则需要显式释放；共享资源按实际所有权清理，避免使用中的资源被提前销毁。
- **所有 Canvas 复用受保护的事件工厂。** 新增画布需接入 `createCanvasEvents`，保留默认拾取能力，并处理异步初始化期间宿主已卸载的情况；清理前再次确认节点已脱离 DOM，避免误停同步重新插入的画布。
- **取消网络请求不等于异步链结束。** 请求可能已经进入解析或数据源入集合阶段，每个 `await` 后还要检查本次请求是否仍有效；旧请求的 `finally` 不能清掉新请求的加载状态。
- **事件值同步读取。** 在事件处理器内取得 `valueAsNumber` 等普通值，再传给 React 状态更新；不能在延迟 updater 中继续访问 `event.currentTarget`。
- **区分点击与完整拖动。** R3F 的 `delta` 只表示按下与松开的直线距离；看房移动额外记录途中最大位移，防止拖动绕回起点后误走动。变换手柄还需处理 `pointercancel`、`lostpointercapture` 和窗口失焦。
- **重试必须清掉失败状态。** Cesium 已失败的影像瓦片不会因图层重新显示而自动重试，需重建失败图层与 provider，并解除旧实例的错误监听；正常显隐继续复用图层。
- **调速使用时间增量。** 动画累计「本帧时长 × 速度」，切换速度时保留当前相位；从后台恢复时限制单帧步长，避免跳跃。修改模型矩阵后也要保证拾取包围体覆盖新位置。
- **注释与真实行为一致。** 合成数据、开放截面、离散通视和近似量测应继续写明适用范围；修改实现时同步更新相邻注释、目录描述和针对性测试。

## 常见能力覆盖

项目在原有 **8 个 Three.js / 26 个 Cesium** 示例上新增 **23 / 24 个**示例。下表概括覆盖范围，完整入口见后续目录；每个新增页面都有实际场景和交互控件。

| 能力 | Three.js | Cesium |
| --- | --- | --- |
| 基础场景与相机 | 几何细分、法线、透视 / 正交、轨道控制、多视口 | 地球初始化、二三维切换、相机飞行 / 漫游、WGS84 / ECEF / ENU |
| 材质、纹理与光照 | PBR、棋盘 UV、采样对照、灯光阴影、贴花 | 影像图层、动态水面、大气雾效、日照阴影 |
| 模型与动画 | glTF、关键帧、曲线、Morph Target、骨骼蒙皮 | glTF、3D Tiles、CZML、轨迹回放、合成卫星与圆锥传感器 |
| 交互与编辑 | 射线拾取、轴向变换、拖拽摆放、实例拾取、Sprite 标注 | 点位拾取、几何绘制、GeoJSON 导出、圆形缓冲筛选 |
| 渲染与性能 | 粒子星系、批量实例、LOD、离屏渲染、反射、后处理 | 聚合、批量点、GPU 飞线、数字孪生、雨雪后处理 |
| 地图与数据接入 | 中国三维地图与城市撒点、全景图、VR 看房、完整公寓点击漫游 | GeoJSON、KML、WMS、WMTS、WFS、分级专题与影像配准 |
| 剖切与量测 | 材质局部剖切与开放截面 | 距离 / 面积、地形剖面 / 贴地 / 近似通视、地球与瓦片裁剪 |

## Three.js 示例

目录数据源为 `src/three/examples.ts`。原有 8 个页面保留 `#/orbit-controls`、`#/map` 等路径，新增 23 个页面使用 `#/three/:exampleId`。所有目录项都能通过左侧分类或搜索进入。

| 分类 | 示例 | 路由 | 主要内容 |
| --- | --- | --- | --- |
| 基础场景 | 轨道控制器 | `#/orbit-controls` | 相机环绕、缩放与平移。 |
| 基础场景 | 几何体与法线 | `#/three/geometries` | 比较基础几何、细分、线框与法线着色，理解网格结构。 |
| 基础场景 | 透视与正交相机 | `#/three/cameras` | 对比透视缩短与正交投影，调节视野并观察相同尺寸的物体。 |
| 材质与光照 | PBR 材质 | `#/three/materials` | 调整金属度、粗糙度、清漆和透射，比较塑料、金属与玻璃。 |
| 材质与光照 | 灯光与阴影 | `#/three/lighting` | 切换平行光、聚光灯和点光源，调节光照与实时阴影。 |
| 材质与光照 | 纹理与 UV | `#/three/textures` | 调整本地棋盘的 UV 重复与旋转，对比最近邻、线性加 Mipmap 采样，并切换平面与立方体。 |
| 材质与光照 | 贴花投射 | `#/three/decals` | 点击三维表面投射贴花，调整尺寸和方向，理解表面法线与投影。 |
| 模型与动画 | glTF 模型加载 | `#/three/model-loader` | 加载并归一化本地 GLB，调整比例、朝向和线框，观察加载状态并支持重试。 |
| 模型与动画 | 关键帧动画 | `#/three/animation` | 用 AnimationMixer 播放巡航、挥手和弹跳关键帧，调节速度、暂停或从头播放。 |
| 模型与动画 | 曲线路径运动 | `#/three/curves` | 切换起伏环线与空间 8 字路径，按弧长控制速度、沿切线调整朝向，并可暂停或隐藏路线。 |
| 模型与动画 | 形态变形 | `#/three/morph` | 通过位置和法线 Morph Target 在球体、立方体和波纹形态间混合，支持权重调节与自动播放。 |
| 模型与动画 | 骨骼蒙皮 | `#/three/skinning` | 将顶点按权重绑定到骨骼，控制骨骼弯曲并观察连续的网格变形。 |
| 交互与编辑 | 射线拾取 | `#/three/picking` | 点击或悬停物体，读取业务属性并切换高亮。 |
| 交互与编辑 | 变换控制器 | `#/three/transform` | 通过轴向手柄平移、旋转和缩放模型，切换局部坐标与吸附。 |
| 交互与编辑 | 精灵与标注 | `#/three/sprites` | 用本地纹理生成始终朝向相机的 Sprite 标注，调节尺寸、距离衰减与场景遮挡。 |
| 交互与编辑 | 拖拽摆放 | `#/three/drag-controls` | 将物体拖动到地面上的指定位置，切换网格吸附并读取坐标。 |
| 特效与渲染 | 粒子星系 | `#/three/particles` | 用 2000～30000 个合成粒子绘制四旋臂星系，调节数量、尺寸与旋转速度，并支持暂停。 |
| 特效与渲染 | 局部剖切 | `#/three/clipping` | 沿 X、Y、Z 轴调整局部裁剪平面，开关辅助线与双面材质；切口为开放截面。 |
| 特效与渲染 | 离屏渲染 | `#/three/render-target` | 将独立场景实时映射到屏幕，切换离屏分辨率、物体、旋转速度与暂停状态。 |
| 特效与渲染 | 后处理 | `#/postprocessing` | 组合辉光、景深和色调效果。 |
| 特效与渲染 | 着色器 | `#/shader` | 探索程序材质与 GPU 动画。 |
| 特效与渲染 | 平面反射 | `#/three/reflector` | 使用反射相机与离屏纹理绘制动态镜面，比较反射精度和普通平面。 |
| 特效与渲染 | 多视口渲染 | `#/three/multi-view` | 以透视、俯视和侧视相机同时观察共享场景，理解视口与裁剪区域。 |
| 性能与物理 | 实例化 | `#/instancing` | 批量绘制大量重复物体，减少绘制调用。 |
| 性能与物理 | 物理世界 | `#/physics` | 刚体碰撞与物理模拟。 |
| 性能与物理 | 多级细节 LOD | `#/three/lod` | 根据相机距离自动切换三级球体网格，显示当前等级并用线框比较复杂度。 |
| 性能与物理 | 实例拾取 | `#/three/instanced-picking` | 在 1000～5000 个实例中拾取真实 instanceId，按编号选中并只更新单实例颜色。 |
| 地图与空间 | 三维地图 | `#/map` | 挤出中国地图、省份升降和城市撒点。 |
| 地图与空间 | 全景图 | `#/panorama` | 全景贴图和空间漫游。 |
| 地图与空间 | VR看房 | `#/vr-house` | 室内空间和看房交互。 |
| 地图与空间 | 全局看房 | `#/three/house-tour` | 探索 80㎡完整三维合成公寓，在总览与漫游之间切换，通过地面、房间和小地图点击移动并避开墙体与家具。 |

三维地图保留省份升降、12 个城市撒点及点击信息卡片；设备数量与状态为模拟数据。原有全景图、VR 看房、后处理、实例化、物理世界和着色器入口继续保留。

**全局看房**入口为 `#/three/house-tour`。公寓由本地三维几何生成，名义面积为 80㎡，包含客厅、餐厅、厨房、主卧、次卧和浴室六个空间。总览支持旋转和缩放；点击地面空地、房间按钮 / 标注或小地图可进入室内，沿规划路线平滑步行，漫游中拖动可调整观察方向。导航使用 0.2m 网格 A*，为身体预留 0.22m 半径，避开墙体及家具，路径平滑后仍检查整段通行条件。页面提供步行速度调节、返回总览、Esc / 按钮停止和重置。户型、家具与面积均为合成教学数据，无需在线模型、全景图片或外部服务。

新增场景中，glTF 页面提供实际加载 / 错误状态与重试；关键帧支持动作切换与重播；曲线物体随切线转向；实例拾取读取真实 `instanceId`。纹理使用本地 Canvas，离屏屏幕使用实际 `WebGLRenderTarget`；LOD、Morph Target、骨骼蒙皮和镜面也使用对应引擎能力。相机距离、数量、速度、材质等参数由页面控件实时调整。

## Cesium 示例

目录数据源为 `src/cesium/examples.ts`。全部 50 个示例使用 `#/cesium/:exampleId`；访问 `#/cesium` 会跳转至 `#/cesium/globe`。本轮新增数据接入、地形量测、环境特效和动态行业场景，原有 26 个入口保持不变。

| 分类 | 示例 | 路由 | 主要内容 |
| --- | --- | --- | --- |
| 图层 | 地球初始化 | `#/cesium/globe` | 从太空观察地球，探索经纬度、相机与离线自然地球底图。 |
| 图层 | 影像图层 | `#/cesium/imagery` | 切换本地底图与 OpenStreetMap，实时调整影像亮度和透明度。 |
| 图层 | 经纬网 | `#/cesium/grid` | 在地球上叠加经纬网与瓦片坐标，理解地理坐标和影像切片。 |
| 图层 | 地形夸张 | `#/cesium/terrain` | 使用本地生成的演示山地，交互调节地形夸张倍数。地形为合成数据。 |
| 图层 | GeoJSON 数据 | `#/cesium/geojson` | 加载本地 GeoJSON 演示区域，切换填充色与拉伸高度。 |
| 图层 | 3D Tiles 建筑 | `#/cesium/tiles3d` | 加载本地 3D Tiles 演示建筑，观察模型着色、包围盒与空间定位。 |
| 图层 | WMS 地图服务 | `#/cesium/wms` | 使用公开 NASA GIBS WMS 加载影像，观察图层参数与透明度。在线服务需联网。 |
| 图层 | WMTS 瓦片服务 | `#/cesium/wmts` | 加载公开 WMTS 地理瓦片，理解矩阵集、级别与瓦片编号。在线服务需联网。 |
| 图层 | 影像配准叠加 | `#/cesium/image-overlay` | 将本地生成的专题图配准到指定地理范围，调整覆盖影像的透明度。 |
| 单体对象 | 点与文字标签 | `#/cesium/points` | 用点和标签标注城市，通过距离缩放保持不同视角下的可读性。 |
| 单体对象 | 线与线型 | `#/cesium/polylines` | 对比发光线、虚线和箭头线，调整线宽并观察大地线插值。 |
| 单体对象 | 面与拉伸 | `#/cesium/polygons` | 比较普通多边形、带孔多边形与立体拉伸面的几何表达。 |
| 单体对象 | 立体几何 | `#/cesium/volumes` | 展示盒子、圆锥、球、走廊与墙体，调节透明度观察内部结构。 |
| 单体对象 | glTF 模型 | `#/cesium/model` | 加载本地生成的 glTF 建筑模型，交互调整朝向和比例。 |
| 场景 | 相机飞行 | `#/cesium/camera` | 飞往不同城市，观察相机位置、俯仰和目标区域之间的关系。 |
| 场景 | 二三维切换 | `#/cesium/scene-mode` | 在三维地球、二维地图与哥伦布视图之间平滑切换。 |
| 场景 | 拾取与坐标 | `#/cesium/picking` | 点击城市标记读取属性，点击地球获取经纬度坐标。 |
| 场景 | 影像卷帘 | `#/cesium/split` | 拖动卷帘位置，对比同一区域的自然地球底图和网格图层。 |
| 场景 | 相机漫游 | `#/cesium/camera-tour` | 按多个观察站点自动漫游，支持暂停、下一站和重置路线。 |
| 场景 | 坐标转换 | `#/cesium/coordinates` | 比较经纬度、地心地固坐标与局部东-北-天坐标系，查看不同位置的空间轴线。 |
| 可视化 | 迁徙飞线 | `#/cesium/flylines` | 白色光点沿城市弧线连续飞行，拖出渐隐收细的青蓝尾光。支持调速、尾长和发光强度。 |
| 可视化 | 数字孪生 | `#/cesium/digital-twin` | 探索星港夜景城区：发光建筑、流动路网、河道、雷达与告警巡检。建筑与运行指标均为合成演示数据。 |
| 可视化 | 轨迹回放 | `#/cesium/flight` | 基于采样时间和位置回放演示航线，支持暂停、继续和跟随。 |
| 可视化 | 网格热力图 | `#/cesium/heatmap` | 以合成热度为网格着色，通过阈值筛选与高度表达数据分布。 |
| 可视化 | 城市柱状图 | `#/cesium/bars` | 将演示指标映射为城市立体柱高，实时调节比例。数值不代表真实统计。 |
| 可视化 | 点扩散 | `#/cesium/pulse` | 使用动态属性驱动扩散圆半径，观察时间、透明度和几何的联动。 |
| 可视化 | 点聚合 | `#/cesium/clustering` | 将大量演示点聚合为带计数的图钉，调整聚合半径并通过缩放展开。 |
| 可视化 | 分级专题图 | `#/cesium/thematic` | 根据演示属性进行分级着色，调整阈值与透明度，观察数据驱动的区域样式。 |
| 量测 | 距离量测 | `#/cesium/distance` | 在地球上选取多个点，计算 WGS84 椭球表面的分段测地距离。 |
| 量测 | 面积量测 | `#/cesium/area` | 交互绘制多边形，估算局部区域面积；适合小范围演示。 |
| 分析 | 裁剪平面 | `#/cesium/clipping` | 通过裁剪平面切开地球，调节裁剪距离观察实际裁剪结果。 |
| 分析 | 水位模拟 | `#/cesium/flooding` | 在合成演示园区中调整水面高度，观察建筑与水位的空间关系。 |
| 分析 | 地形通视 | `#/cesium/sightline` | 通过离散地形采样估算两点间的遮挡，比较通视线和遮挡线。非完整可视域分析。 |
| 分析 | 圆形缓冲区 | `#/cesium/buffer` | 设置地理半径，筛选位于圆形缓冲范围内的演示点。 |
| 分析 | 日照与阴影 | `#/cesium/shadows` | 调整场景时间，观察合成建筑的日照方向和实时投影。 |
| 分析 | 3D Tiles 剖切 | `#/cesium/tiles-clipping` | 对本地建筑瓦片应用裁剪平面，交互调整剖切位置与方向。 |
| 编辑 | 绘制几何 | `#/cesium/drawing` | 在地球上交互绘制点、线和面，支持撤销和清空。 |
| 编辑 | GeoJSON 绘制与导出 | `#/cesium/geojson-export` | 交互组织几何对象并导出标准 GeoJSON，演示地理数据的本地读写流程。 |
| 数据加载 | CZML 时序数据 | `#/cesium/czml` | 加载本地 CZML 移动对象与路径，控制时钟、回放速度和跟随。轨迹为合成数据。 |
| 数据加载 | KML 数据加载 | `#/cesium/kml` | 使用 KmlDataSource 加载本地点、线和面，观察地理标注与样式。 |
| 数据加载 | WFS 要素服务 | `#/cesium/wfs` | 按需请求公开 WFS 要素服务，并将返回的矢量要素显示在地球上。 |
| 性能 | 海量点批量绘制 | `#/cesium/primitives` | 使用 PointPrimitiveCollection 批量绘制大量演示点，调节点数与样式。 |
| 地形与量测 | 地形剖面 | `#/cesium/terrain-profile` | 沿指定剖线采样合成 DEM，绘制高程曲线并定位采样路径。 |
| 地形与量测 | 地形贴地 | `#/cesium/terrain-clamp` | 对比贴地对象与固定高程对象，观察地形采样和高度参考的差异。 |
| 场景特效 | 雨雪后处理 | `#/cesium/weather` | 在三维场景上叠加动态雨雪，调整密度与播放状态。 |
| 场景特效 | 动态水面 | `#/cesium/water` | 使用本地法线纹理和原生水面材质模拟波纹，调整水面参数。 |
| 场景特效 | 大气与雾效 | `#/cesium/atmosphere` | 调节地球大气、雾与光照参数，比较不同环境下的地表表现。 |
| 动态场景 | 卫星轨道 | `#/cesium/satellite` | 沿合成轨道演示卫星运动与地面投影，支持时间控制。轨道非真实星历。 |
| 动态场景 | 圆锥传感器 | `#/cesium/sensors` | 使用原生圆锥体表示传感范围，调整方位、俯仰和量程并演示扫描；不包含地形可视域分析。 |
| 行业场景 | 地下管网 | `#/cesium/underground` | 显示合成地下管线与节点，通过地球透明度观察埋设深度和空间关系。 |

地球场景通用操作为拖动旋转、滚轮缩放、中键或 Ctrl + 拖动倾斜。量测和绘制使用左键添加顶点、右键或控制面板按钮完成；具体要求见场景内提示。每个示例提供“重置示例”入口。

### 数字孪生与迁徙飞线

数字孪生入口为 `#/cesium/digital-twin`。星港城区包含 **196 栋合成建筑、30 条道路和 3 处演示告警**，以弯曲河道、跨河桥梁、橙色交通路网与青蓝地标构成夜景。建筑窗格、扫描、流动道路、水面和雷达使用程序材质；布局与运行数据均在本地生成，不加载参考站的城区模型、在线私服或专有 KQ 扩展。

点击建筑可查看模拟入驻率、日用电量等属性；控制面板支持暂停 / 继续、镜头环绕、雷达和辉光开关、逐个定位告警及返回城区总览，并可调整动画速度与建筑亮度。拖动或缩放会停止镜头环绕。这里的数字孪生用于展示场景与交互组织，未接入真实设备、物联网数据或上海实景建筑。

迁徙飞线入口为 `#/cesium/flylines`。五条演示航线从武汉出发，在深色底图上显示细线轨迹、亮头、光晕与逐渐收细衰减的尾光。GPU 材质负责尾迹渐变，动画更新材质参数和光点位置；共享光晕纹理由本地 Canvas 生成，无需外部图片。控制面板支持 **流动速度、渐变尾长、发光强度、暂停 / 继续和重置视角**。

## 数据与适用范围

默认 Cesium 示例不需要 Cesium ion Token，也不依赖参考站的私有服务。底图使用随 Cesium 分发的本地 Natural Earth II 影像，分辨率较低，放大后不会出现街道级细节；地形由程序生成，GLB 与 3D Tiles 建筑资源随项目提供。新增 Three.js 示例中的棋盘、精灵标注和贴花纹理同样在本地生成。在线服务均由页面上的加载按钮主动启用，具体边界如下。

| 数据入口 | 是否联网 | 数据来源与说明 |
| --- | --- | --- |
| 自然地球底图、程序地形、GLB / 3D Tiles、数字孪生 | 无需外网 | 静态资源随项目提供；地形和城区为本地合成数据 |
| 全局看房 | 无需外网 | 房屋、家具和导航网格在本地生成；80㎡为合成户型的名义面积 |
| CZML、KML、GeoJSON 专题、聚合、批量点、影像配准 | 无需外网 | 使用内存对象、Blob 或本地 Canvas 生成演示数据 |
| OSM 底图 | 点击 OpenStreetMap 后联网 | OpenStreetMap 公开瓦片，画布保留数据署名 |
| WMS / WMTS | 点击加载公开服务后联网 | NASA GIBS Blue Marble 公开影像，非实时观测数据 |
| WFS | 点击加载公开 WFS 后联网 | GeoSolutions GeoServer 的美国州界示例，非实时业务数据 |
| GeoJSON 导出 | 无需外网 | 浏览器生成下载文件，不上传绘制内容 |

公开服务受网络、CORS 和服务可用性影响。加载失败会在页面提示，保留本地地球；可通过页面按钮重试，不需要配置 Token。

场景已在名称、标签或说明中标明合成和演示数据：地形、GeoJSON 区域、热度、城市指标、迁徙轨迹及园区建筑均用于教学，不代表真实地形、统计或业务结果。数字孪生城区采用固定种子生成，建筑、道路、模拟入驻率、能耗及三个告警都不是实时业务数据；经纬度用于场景定位，不意味着模型对应当地真实建筑。

- 距离量测计算 WGS84 椭球表面的分段测地距离，不包含地形起伏。
- 面积量测采用局部 ENU 切平面投影与鞋带公式，是近似结果。建议顶点跨度 **≤ 100 km**，边界不要自交；结果不包含地形表面积。
- 裁剪示例使用实际 Cesium 裁剪平面，底面和侧壁为教学示意几何，不提供真实地质剖面。
- 水位示例通过改变合成园区中的水面高度展示空间关系，不包含真实地形分析或水动力计算。
- 新增地形剖面、贴地和通视使用程序合成 DEM。通视通过离散采样近似估算，不等于完整可视域分析，也不包含实景建筑遮挡。
- 日照阴影使用太阳方向与合成建筑展示投影；雨雪是屏幕后处理效果，不是气象预报。
- 卫星轨道、圆锥传感器和地下管网均为合成演示，不对应真实星历、设备覆盖或管线资产。
- Three.js 局部剖切展示材质裁剪，截面不自动封口；数字孪生、撒点和专题指标也不代表真实监测结果。

## 静态部署与资源

每次向 `main` 推送后，GitHub Actions 会按锁文件安装依赖，执行静态检查、单元测试和生产构建。全部通过后，自动将 `dist/` 发布到 GitHub Pages。[查看部署记录](https://github.com/jasw555/threejs-react-examples/actions/workflows/pages.yml)

项目使用 Hash 路由和 Vite 的 `base: "./"`。构建后将 `dist` 中的完整内容部署到静态服务器根目录或子目录，例如 `https://example.com/webgl/#/cesium/globe`。Hash 后的路径由浏览器处理，服务器无需为每个示例配置 history fallback；子目录地址应以 `/` 结尾。

`vite.config.ts` 通过 `vite-plugin-static-copy` 在开发服务和生产构建中提供 Cesium 的 `Workers`、`Assets`、`Widgets`、`ThirdParty`，统一位于 `cesium/` 下。部署时需一并保留这些目录，不能只复制 JavaScript 分包。`src/cesium/viewer.ts` 根据应用基路径设置 Cesium 资源地址，以兼容子目录。

`public/cesium-demo/` 中的 `buildings.glb` 和 `tileset.json` 为本项目生成的原创小型建筑资源，可以重新生成：

```sh
node scripts/generateCesiumAssets.mjs
```

该命令更新上述本地模型文件。Cesium 引擎按路由懒加载，分包大小以每次 `pnpm build` 输出为准。引擎代码不进入 Three.js 初始包，首次进入 Cesium 时才加载。新增 Three.js 基础、进阶、扩展示例按页面组组织；Cesium 数据与分析组按需动态导入。模型、纹理和 Workers 的静态资源体积独立于 JavaScript 分包。

## 扩展示例

| 入口 | 职责 |
| --- | --- |
| `src/three/examples.ts` | 31 个 Three.js 示例元数据与基础 / 进阶 / 扩展分组 |
| `src/router/routes.tsx` | 原有页面路由，以及 Three.js / Cesium 参数路由 |
| `src/router/lazy.tsx` | 页面懒加载边界 |
| `src/layout/NavigationBar/` | 引擎切换、搜索、分类与响应式导航 |
| `src/cesium/examples.ts` | Cesium 示例 ID、名称、分类、描述和标签 |
| `src/cesium/setupExample.ts`、`src/cesium/sceneGroups.ts` | 原有场景分派与新增数据 / 分析组的动态加载 |
| `src/pages/three-examples/basic/`、`advanced/`、`extended/` | 23 个新增 Three.js 场景的三个分派组，分别为 6 / 11 / 6 个 |
| `src/pages/house-tour/` | 完整合成公寓、总览 / 漫游相机、碰撞寻路与交互小地图；由扩展组独立懒加载 |
| `src/cesium/scenes/` | 图层、几何、相机、可视化、交互与模型实现 |
| `src/cesium/types.ts` | 示例会话、按钮与滑块的接口 |
| `src/cesium/viewer.ts` | Viewer 初始化与静态资源地址 |
| `src/pages/cesium/` | 画布、控制面板、加载和错误状态，以及 Viewer 生命周期 |
| `src/cesium/measurements.ts` | 距离与面积计算、数值格式化 |
| `src/cesium/digitalCityData.ts` | 固定种子的合成城区、道路、河道、地标预留与模拟指标 |
| `src/cesium/scenes/digitalCity.ts`、`digitalCityMaterials.ts` | 数字孪生场景、建筑属性拾取与程序材质 |
| `src/cesium/scenes/flylines.ts`、`src/cesium/flylineMath.ts` | 飞线 GPU 尾迹、控制器与路径和时间计算 |
| `scripts/generateCesiumAssets.mjs` | 生成本地原创模型和瓦片入口 |

新增 Cesium 示例时，先在目录中添加唯一 ID 与准确说明，再实现场景并接入 `setupExample.ts`。场景返回 `ExampleSession`，通过 `actions`、`sliders` 提供控制；自建事件监听器、Blob URL 和异步资源需要在 `dispose` 中释放，并处理异步加载完成前 Viewer 已销毁的情况。目录模块保持纯元数据，避免让导航提前导入 Cesium 引擎。

目录与分组一致性由 `tests/example-catalog.test.ts` 检查；`tests/house-navigation.test.ts` 验证房间连通、门洞、人体净空、家具避障和无效点击；其他测试覆盖地图落点、量测、合成城区、曲线、粒子和形变等独立数据 / 数学逻辑。测试范围与渲染检查需要分别评估，本文不将命令通过视为所有浏览器交互已验证。

扩展完成后运行类型检查、测试、lint 和生产构建，并在浏览器验证新示例、引擎切换、直接访问和重置。需要新增网络服务或真实数据时，在示例说明中明确来源、联网要求与计算范围。
