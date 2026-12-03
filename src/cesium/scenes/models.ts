import {
  Cartesian3,
  Cesium3DTileset,
  Cesium3DTileStyle,
  Cesium3DTileColorBlendMode,
  ConstantProperty,
  HeadingPitchRange,
  HeadingPitchRoll,
  Math as CesiumMath,
  ModelGraphics,
  Transforms,
} from 'cesium';
import type { Viewer } from 'cesium';
import type { ExampleSession } from '../types';

const assetDirectory = `${import.meta.env.BASE_URL}cesium-demo/`;

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string') {
    return error.message;
  }
  return '请检查本地模型资源是否完整';
}

/**
 * 先读取并检查本地 GLB 魔数，再交给 Entity 的 ModelGraphics 异步解析与渲染。
 * GPU 模型跟随 Entity/Viewer 回收；此会话另行持有 Blob URL，必须保留到退出，不能在 fetch 完成时就撤销。
 */
async function setupModel(viewer: Viewer, report: (message: string) => void): Promise<ExampleSession> {
  let modelUrl: string;
  try {
    const response = await fetch(`${assetDirectory}buildings.glb`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength < 12 || new DataView(bytes).getUint32(0, true) !== 0x46546c67) {
      throw new Error('资源不是有效的 GLB 文件');
    }
    if (viewer.isDestroyed()) return {};
    modelUrl = URL.createObjectURL(new Blob([bytes], { type: 'model/gltf-binary' }));
  } catch (error: unknown) {
    if (viewer.isDestroyed()) return {};
    throw new Error(`模型加载失败：${errorMessage(error)}`);
  }
  const position = Cartesian3.fromDegrees(116.391, 39.906, 0);
  const model = new ModelGraphics({
    uri: modelUrl,
    scale: 1,
    runAnimations: false,
  });
  const entity = viewer.entities.add({
    name: '原创建筑模型 · glTF 2.0',
    position,
    // HPR 在该地理位置的局部 ENU 坐标架中定义；输入为弧度，避免将地固坐标旋转误作模型朝向。
    orientation: Transforms.headingPitchRollQuaternion(position, new HeadingPitchRoll()),
    model,
  });
  let disposed = false;
  const focus = (): void => {
    if (disposed || viewer.isDestroyed()) return;
    // zoomTo 会等待模型包围球就绪；其 Promise 可能晚于页面卸载完成，回调必须重新检查所有权。
    void viewer.zoomTo(entity, new HeadingPitchRange(CesiumMath.toRadians(30), CesiumMath.toRadians(-25), 360))
      .then((focused: boolean): void => {
        if (focused && !disposed && !viewer.isDestroyed()) {
          report('本地原创 glTF 建筑已载入：拖动滑块调整朝向与比例。');
          viewer.scene.requestRender();
        }
      })
      .catch((error: unknown): void => {
        if (!disposed && !viewer.isDestroyed()) report(`模型加载失败：${errorMessage(error)}`);
      });
  };
  focus();
  report('模型内容加载中，完成后将自动定位本地原创 glTF 建筑…');
  return {
    actions: [{ label: '定位模型', run: focus }],
    sliders: [
      {
        id: 'model-heading', label: '模型朝向', min: 0, max: 360, step: 1, value: 0, unit: '°',
        onChange: (value: number): void => {
          if (disposed || viewer.isDestroyed()) return;
          entity.orientation = new ConstantProperty(Transforms.headingPitchRollQuaternion(
            position, new HeadingPitchRoll(CesiumMath.toRadians(value), 0, 0),
          ));
          viewer.scene.requestRender();
        },
      },
      {
        id: 'model-scale', label: '模型比例', min: 0.3, max: 2, step: 0.1, value: 1, unit: '×',
        onChange: (value: number): void => {
          if (disposed || viewer.isDestroyed()) return;
          model.scale = new ConstantProperty(value);
          viewer.scene.requestRender();
        },
      },
    ],
    dispose: (): void => {
      if (disposed) return;
      disposed = true;
      if (!viewer.isDestroyed()) viewer.entities.remove(entity);
      URL.revokeObjectURL(modelUrl);
    },
  };
}

/**
 * fromUrl 解析瓦片集入口后，内容瓦片仍会按视角继续异步加载，因此单独监听 tileLoad/tileFailed。
 * 加入 scene.primitives 后由集合持有瓦片集；默认 remove 会销毁资源，尚未加入的晚到结果则由本函数销毁。
 */
async function setupTiles(viewer: Viewer, report: (message: string) => void): Promise<ExampleSession> {
  let tileset: Cesium3DTileset;
  try {
    tileset = await Cesium3DTileset.fromUrl(`${assetDirectory}tileset.json`, {
      maximumScreenSpaceError: 8,
    });
  } catch (error: unknown) {
    if (viewer.isDestroyed()) return {};
    throw new Error(`3D Tiles 加载失败：${errorMessage(error)}`);
  }
  // 切换示例可能先销毁 Viewer；晚到的异步资源仍需主动释放。
  if (viewer.isDestroyed()) {
    tileset.destroy();
    return {};
  }
  viewer.scene.primitives.add(tileset);
  tileset.colorBlendMode = Cesium3DTileColorBlendMode.MIX;
  tileset.colorBlendAmount = 0.7;
  let disposed = false;
  let colored = false;
  const removeLoadListener = tileset.tileLoad.addEventListener((): void => {
    if (!disposed && !viewer.isDestroyed()) {
      report('本地 3D Tiles 建筑已载入：可检查包围盒与主题着色。');
      viewer.scene.requestRender();
    }
  });
  const removeFailureListener = tileset.tileFailed.addEventListener((error: unknown): void => {
    if (!disposed && !viewer.isDestroyed()) report(`模型瓦片加载失败：${errorMessage(error)}`);
  });
  const focus = (): void => {
    if (disposed || viewer.isDestroyed()) return;
    void viewer.zoomTo(tileset, new HeadingPitchRange(CesiumMath.toRadians(30), CesiumMath.toRadians(-25), 380))
      .catch((error: unknown): void => {
        if (!disposed && !viewer.isDestroyed()) report(`场景定位失败：${errorMessage(error)}`);
      });
  };
  focus();
  report('模型内容加载中，正在载入本地 3D Tiles 建筑瓦片…');
  return {
    actions: [
      { label: '定位场景', run: focus },
      {
        label: '开关包围盒',
        run: (): void => {
          if (disposed || viewer.isDestroyed()) return;
          tileset.debugShowBoundingVolume = !tileset.debugShowBoundingVolume;
          viewer.scene.requestRender();
          report(tileset.debugShowBoundingVolume ? '已显示瓦片包围盒。' : '已隐藏瓦片包围盒。');
        },
      },
      {
        label: '切换主题着色',
        run: (): void => {
          if (disposed || viewer.isDestroyed()) return;
          colored = !colored;
          tileset.style = colored ? new Cesium3DTileStyle({ color: "color('#55e5bc')" }) : undefined;
          viewer.scene.requestRender();
          report(colored ? '已应用青绿主题着色。' : '已恢复建筑原始材质。');
        },
      },
    ],
    dispose: (): void => {
      // 生命周期清理可能被重复调用；先标记退出，再移除监听，避免清理触发的事件继续更新界面。
      if (disposed) return;
      disposed = true;
      removeLoadListener();
      removeFailureListener();
      // 必须先检查 Viewer，再访问 scene；Viewer 先被销毁时，仅检查独立持有的瓦片集是否尚需释放。
      if (!viewer.isDestroyed()) viewer.scene.primitives.remove(tileset);
      else if (!tileset.isDestroyed()) tileset.destroy();
    },
  };
}

/** 创建本地 glTF 或 3D Tiles 会话；返回会话前后均允许页面退出，资源清理由各加载分支承担。 */
export async function setupModels(
  id: string,
  viewer: Viewer,
  report: (message: string) => void,
): Promise<ExampleSession> {
  if (viewer.isDestroyed()) return {};
  return id === 'tiles3d' ? setupTiles(viewer, report) : setupModel(viewer, report);
}
