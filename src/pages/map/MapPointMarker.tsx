import { useRef, type MouseEvent as ReactMouseEvent, type PointerEvent } from "react";
import { Html } from "@react-three/drei";
import type { ThreeEvent } from "@react-three/fiber";
import { DoubleSide } from "three";
import type { MapPoint } from "./mapPoints";
import styles from "./index.module.scss";

export interface MapPointMarkerProps {
  point: MapPoint;
  position: [number, number, number];
  selected: boolean;
  onSelect: (point: MapPoint) => void;
}

/**
 * 点位与所属省份共用父 Group，升降、平移和缩放会同步带动网格与 Html 标注。
 * 网格走 R3F 的射线事件，文字按钮走 DOM 事件，两条入口都要拦截拖动后的 click，
 * 并阻止冒泡，避免选择城市的同时触发下方省份升降。
 */
export function MapPointMarker({ point, position, selected, onSelect }: MapPointMarkerProps): React.JSX.Element {
  const pointerStart = useRef<{ x: number; y: number } | null>(null);
  const color = point.status === "warning" ? "#ffbd69" : "#6ce7ff";
  const selectMesh = (event: ThreeEvent<MouseEvent>): void => {
    event.stopPropagation();
    if (event.delta <= 3) onSelect(point);
  };
  const startPointer = (event: PointerEvent<HTMLButtonElement>): void => {
    event.stopPropagation();
    pointerStart.current = { x: event.clientX, y: event.clientY };
  };
  const selectButton = (event: ReactMouseEvent<HTMLButtonElement>): void => {
    event.stopPropagation();
    const start = pointerStart.current;
    pointerStart.current = null;
    // 键盘 Enter / Space 产生 detail=0 的 click，没有指针起点，也应允许打开信息。
    if (event.detail > 0 && start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 5) return;
    onSelect(point);
  };

  return <group position={position} name={point.name} onClick={selectMesh}>
    <mesh rotation={[-Math.PI / 2, 0, 0]}>
      <ringGeometry args={[0.105, selected ? 0.21 : 0.17, 32]} />
      <meshBasicMaterial color={color} transparent opacity={selected ? 0.9 : 0.6} side={DoubleSide} depthWrite={false} toneMapped={false} />
    </mesh>
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.002, 0]}>
      <circleGeometry args={[0.25, 32]} />
      <meshBasicMaterial color={color} transparent opacity={0.09} side={DoubleSide} depthWrite={false} toneMapped={false} />
    </mesh>
    <mesh position={[0, 0.17, 0]}>
      <cylinderGeometry args={[0.012, 0.025, 0.34, 8]} />
      <meshBasicMaterial color={color} transparent opacity={0.7} toneMapped={false} />
    </mesh>
    <mesh position={[0, 0.36, 0]}>
      <sphereGeometry args={[selected ? 0.085 : 0.065, 12, 8]} />
      <meshBasicMaterial color={color} toneMapped={false} />
    </mesh>
    <Html center position={[0, 0.36, 0]} zIndexRange={[20, 10]}>
      <button
        id={`map-point-${point.id}`}
        type="button"
        className={styles.markerButton}
        data-status={point.status}
        data-city={point.city}
        aria-label={`查看${point.city}点位信息`}
        aria-pressed={selected}
        onPointerDown={startPointer}
        onPointerUp={(event: PointerEvent<HTMLButtonElement>): void => event.stopPropagation()}
        onPointerCancel={(): void => { pointerStart.current = null; }}
        onClick={selectButton}
      >
        <span className={styles.markerDot} aria-hidden="true" />
        <span className={styles.markerLabel}>{point.city}</span>
      </button>
    </Html>
  </group>;
}
