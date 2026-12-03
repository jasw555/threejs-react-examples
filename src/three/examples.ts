export interface ThreeExample {
  id: string;
  name: string;
  category: string;
  description: string;
  tags: string[];
  path: string;
}

/** 目录保持为纯数据，导航和搜索不会提前加载渲染引擎。 */
export const THREE_EXAMPLES: ThreeExample[] = [
  { id: "orbit-controls", name: "轨道控制器", category: "基础场景", description: "相机环绕、缩放与平移。", tags: ["Camera", "OrbitControls"], path: "/orbit-controls" },
  { id: "geometries", name: "几何体与法线", category: "基础场景", description: "切换几何体和细分级数，用线框或法线颜色查看网格。", tags: ["BufferGeometry", "NormalMaterial"], path: "/three/geometries" },
  { id: "cameras", name: "透视与正交相机", category: "基础场景", description: "对比透视缩短与正交投影，调节视野并观察相同尺寸的物体。", tags: ["PerspectiveCamera", "OrthographicCamera"], path: "/three/cameras" },
  { id: "materials", name: "PBR 材质", category: "材质与光照", description: "调整金属度、粗糙度、清漆和透射，比较塑料、金属与玻璃。", tags: ["MeshPhysicalMaterial", "PBR"], path: "/three/materials" },
  { id: "lighting", name: "灯光与阴影", category: "材质与光照", description: "切换平行光、聚光灯和点光源，调节光照与实时阴影。", tags: ["Lights", "ShadowMap"], path: "/three/lighting" },
  { id: "model-loader", name: "glTF 模型加载", category: "模型与动画", description: "加载建筑模型，调整大小和朝向，或切换为线框。", tags: ["GLTFLoader", "本地模型"], path: "/three/model-loader" },
  { id: "animation", name: "关键帧动画", category: "模型与动画", description: "用 AnimationMixer 播放巡航、挥手和弹跳关键帧，调节速度、暂停或从头播放。", tags: ["AnimationMixer", "KeyframeTrack"], path: "/three/animation" },
  { id: "curves", name: "曲线路径运动", category: "模型与动画", description: "切换起伏环线与空间 8 字路径，按弧长控制速度、沿切线调整朝向，并可暂停或隐藏路线。", tags: ["CatmullRomCurve3", "路径动画"], path: "/three/curves" },
  { id: "picking", name: "射线拾取", category: "交互与编辑", description: "点击或悬停物体，读取业务属性并切换高亮。", tags: ["Raycaster", "交互事件"], path: "/three/picking" },
  { id: "transform", name: "变换控制器", category: "交互与编辑", description: "通过轴向手柄平移、旋转和缩放模型，切换局部坐标与吸附。", tags: ["TransformControls", "编辑"], path: "/three/transform" },
  { id: "particles", name: "粒子星系", category: "特效与渲染", description: "用 2,000 到 30,000 颗粒子绘制四条旋臂，可调整粒子大小和星系转速。", tags: ["Points", "BufferGeometry"], path: "/three/particles" },
  { id: "clipping", name: "局部剖切", category: "特效与渲染", description: "沿 X、Y、Z 轴调整局部裁剪平面，开关辅助线与双面材质；切口为开放截面。", tags: ["ClippingPlanes", "剖切"], path: "/three/clipping" },
  { id: "render-target", name: "离屏渲染", category: "特效与渲染", description: "将独立场景实时映射到屏幕，切换离屏分辨率、物体、旋转速度与暂停状态。", tags: ["WebGLRenderTarget", "useFBO"], path: "/three/render-target" },
  { id: "postprocessing", name: "后处理", category: "特效与渲染", description: "组合辉光、景深和色调效果。", tags: ["Bloom", "EffectComposer"], path: "/postprocessing" },
  { id: "shader", name: "着色器", category: "特效与渲染", description: "探索程序材质与 GPU 动画。", tags: ["ShaderMaterial", "GLSL"], path: "/shader" },
  { id: "instancing", name: "实例化", category: "性能与物理", description: "批量绘制大量重复物体，减少绘制调用。", tags: ["InstancedMesh", "性能"], path: "/instancing" },
  { id: "physics", name: "物理世界", category: "性能与物理", description: "刚体碰撞与物理模拟。", tags: ["Rapier", "RigidBody"], path: "/physics" },
  { id: "map", name: "三维地图", category: "地图与空间", description: "挤出中国地图、省份升降和城市撒点。", tags: ["GeoJSON", "点击信息"], path: "/map" },
  { id: "panorama", name: "全景图", category: "地图与空间", description: "全景贴图和空间漫游。", tags: ["Panorama", "Texture"], path: "/panorama" },
  { id: "vr-house", name: "VR看房", category: "地图与空间", description: "室内空间和看房交互。", tags: ["VR", "空间导航"], path: "/vr-house" },
  { id: "house-tour", name: "全局看房", category: "地图与空间", description: "在约 80 平方米的两居室内漫游，点击房间或地面即可步行前往。", tags: ["完整三维户型", "点击漫游", "A* 寻路"], path: "/three/house-tour" },
  { id: "textures", name: "纹理与 UV", category: "材质与光照", description: "调整本地棋盘的 UV 重复与旋转，对比最近邻、线性加 Mipmap 采样，并切换平面与立方体。", tags: ["CanvasTexture","UV"], path: "/three/textures" },
  { id: "sprites", name: "精灵与标注", category: "交互与编辑", description: "用本地纹理生成始终朝向相机的 Sprite 标注，调节尺寸、距离衰减与场景遮挡。", tags: ["Sprite","空间标注"], path: "/three/sprites" },
  { id: "lod", name: "多级细节 LOD", category: "性能与物理", description: "根据相机距离自动切换三级球体网格，显示当前等级并用线框比较复杂度。", tags: ["LOD","距离分级"], path: "/three/lod" },
  { id: "morph", name: "形态变形", category: "模型与动画", description: "通过位置和法线 Morph Target 在球体、立方体和波纹形态间混合，支持权重调节与自动播放。", tags: ["MorphTargets","顶点插值"], path: "/three/morph" },
  { id: "skinning", name: "骨骼蒙皮", category: "模型与动画", description: "将顶点按权重绑定到骨骼，控制骨骼弯曲并观察连续的网格变形。", tags: ["SkinnedMesh","Skeleton"], path: "/three/skinning" },
  { id: "drag-controls", name: "拖拽摆放", category: "交互与编辑", description: "将物体拖动到地面上的指定位置，切换网格吸附并读取坐标。", tags: ["射线与平面","拖拽"], path: "/three/drag-controls" },
  { id: "decals", name: "贴花投射", category: "材质与光照", description: "点击球面贴上图案，可调整下一张贴花的大小和方向。", tags: ["DecalGeometry","表面交互"], path: "/three/decals" },
  { id: "reflector", name: "平面反射", category: "特效与渲染", description: "使用反射相机与离屏纹理绘制动态镜面，比较反射精度和普通平面。", tags: ["Reflector","镜面"], path: "/three/reflector" },
  { id: "multi-view", name: "多视口渲染", category: "特效与渲染", description: "从透视、俯视和侧视三个角度同时观察模型。", tags: ["Viewport","Scissor","多相机"], path: "/three/multi-view" },
  { id: "instanced-picking", name: "实例拾取", category: "性能与物理", description: "点击柱体查看实例编号，也可以按编号选中并高亮。", tags: ["InstancedMesh","instanceId"], path: "/three/instanced-picking" },
];

export const BASIC_EXPERIMENT_IDS = ["geometries", "cameras", "materials", "lighting", "picking", "transform"];
export const ADVANCED_EXPERIMENT_IDS = ["model-loader", "animation", "curves", "particles", "clipping", "render-target", "textures", "sprites", "lod", "morph", "instanced-picking"];
// 全局看房复用扩展组入口，但房屋页面内部保留独立懒加载，避免其他示例提前加载户型。
export const EXTENDED_EXPERIMENT_IDS = ["skinning", "drag-controls", "decals", "reflector", "multi-view", "house-tour"];

export function getThreeExample(id: string | undefined): ThreeExample | undefined {
  return THREE_EXAMPLES.find((example: ThreeExample): boolean => example.id === id);
}
