import Svg, { Circle, G, Path, Polygon, Polyline, Rect } from "react-native-svg";
import { DRAW_H, DRAW_W, type HoleDrawing, type Pt } from "@/geo/holeDrawing";
import { color } from "@/theme";

const points = (ring: Pt[]) => ring.map((p) => p.join(",")).join(" ");
const oval = (cx: number, cy: number, rx: number, ry: number): Pt[] =>
  Array.from({ length: 24 }, (_, i) => [cx + rx * Math.cos((i * Math.PI) / 12), cy + ry * Math.sin((i * Math.PI) / 12)]);

// for a course whose map has no hole lines
const GENERIC: HoleDrawing = {
  line: [[36, 160], [100, 116], [160, 104], [222, 56], [280, 44]],
  tee: [36, 160],
  flag: [282, 46],
  fairways: [],
  greens: [oval(282, 46, 46, 31)],
  tees: [],
  bunkers: [oval(232, 80, 17, 9), oval(322, 80, 13, 8)],
  water: [oval(300, 176, 110, 42)],
};

/** A flat picture of a hole. Decorative: the card around it names the course. */
export function HolePicture({ hole }: { hole: HoleDrawing | null }) {
  const d = hole ?? GENERIC;
  const shapes = (rings: Pt[][], fill: string) => rings.map((ring, i) => <Polygon key={`${fill}${i}`} points={points(ring)} fill={fill} />);
  return (
    // the box keeps the drawing's shape, so no phone width crops the flag
    <Svg width="100%" style={{ aspectRatio: DRAW_W / DRAW_H }} viewBox={`0 0 ${DRAW_W} ${DRAW_H}`} accessible={false}>
      <Rect width={DRAW_W} height={DRAW_H} fill={color.map} />
      {d.fairways.length === 0 && (
        <Polyline points={points(d.line)} fill="none" stroke={color.fairway} strokeWidth={36} strokeLinecap="round" strokeLinejoin="round" />
      )}
      {shapes(d.fairways, color.fairway)}
      {shapes(d.water, color.water)}
      {shapes(d.tees, color.turf)}
      {shapes(d.greens, color.turf)}
      {shapes(d.bunkers, color.sand)}
      <Polyline points={points(d.line)} fill="none" stroke={color.onMap} strokeWidth={2} strokeDasharray="3 7" strokeLinecap="round" />
      <Circle cx={d.tee[0]} cy={d.tee[1]} r={4} fill={color.onMap} />
      <G x={d.flag[0]} y={d.flag[1]}>
        <Path d="M0 0V-32" stroke={color.onMap} strokeWidth={3} strokeLinecap="round" />
        <Path d="M1 -31L27 -23L1 -15Z" fill={color.flag} />
      </G>
    </Svg>
  );
}
