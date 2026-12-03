import type { KeyboardEvent } from "react";
import { HOUSE_BOUNDS, HOUSE_OBSTACLES, HOUSE_ROOMS, HOUSE_WALLS, type HousePoint } from "./houseData";
import type { HousePose } from "./HouseCamera";

export interface HousePlanProps { pose: HousePose; path: HousePoint[]; activeRoom: string | undefined; onSelect: (point: HousePoint, roomId?: string) => void }

/** 小地图与模型/寻路共用米制坐标；SVG 中 z 向下，恰好对应从北向南的户型方向。 */
export function HousePlan({ pose, path, activeRoom, onSelect }: HousePlanProps): React.JSX.Element {
  const activate = (event: KeyboardEvent<SVGGElement>, point: HousePoint, id: string): void => {
    if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onSelect(point, id); }
  };
  return <svg viewBox="-5.6 -4.5 11.2 9" role="group" aria-label="可点击的户型导航">
    <rect x={HOUSE_BOUNDS.minX} y={HOUSE_BOUNDS.minZ} width="10" height="8" rx="0.1" fill="#111e2a" />
    {HOUSE_ROOMS.map((room) => <g key={room.id} role="button" tabIndex={0} aria-label={`前往${room.name}`} onClick={(): void => onSelect(room.position, room.id)} onKeyDown={(event): void => activate(event, room.position, room.id)}>
      <rect x={room.bounds.minX} y={room.bounds.minZ} width={room.bounds.maxX - room.bounds.minX} height={room.bounds.maxZ - room.bounds.minZ} fill={activeRoom === room.id ? "#355950" : "#20313e"} stroke="#101d29" strokeWidth="0.06" />
      <text x={(room.bounds.minX + room.bounds.maxX) / 2} y={(room.bounds.minZ + room.bounds.maxZ) / 2 + 0.15} textAnchor="middle" fill="#b9d1d7" fontSize="0.4">{room.name}</text>
    </g>)}
    <g pointerEvents="none">
      {HOUSE_OBSTACLES.map((item) => <rect key={item.id} x={item.x - item.width / 2} y={item.z - item.depth / 2} width={item.width} height={item.depth} fill="#b7c5c824" />)}
      {HOUSE_WALLS.map((wall) => <rect key={wall.id} x={wall.x - wall.width / 2} y={wall.z - wall.depth / 2} width={wall.width} height={wall.depth} fill="#a9bcc4" />)}
      {path.length > 1 && <polyline points={path.map((point): string => `${point[0]},${point[1]}`).join(" ")} fill="none" stroke="#79e3c6" strokeWidth="0.08" strokeDasharray=".15 .1" />}
      <circle cx={pose.point[0]} cy={pose.point[1]} r="0.35" fill="#092c33" stroke="#8af0d8" strokeWidth=".07" />
      <path d="M0,-.27 L.17,.18 L0,.09 L-.17,.18 Z" fill="#94ffe1" transform={`translate(${pose.point[0]} ${pose.point[1]}) rotate(${-pose.yaw * 180 / Math.PI})`} />
    </g>
  </svg>;
}
