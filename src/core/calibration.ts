import { hitAt, RADII, type Hit } from './board';
import { homography, project, type Homography, type Point } from './homography';

function onBoard(radius: number, degrees: number): Point {
  const a = (degrees * Math.PI) / 180;
  return { x: radius * Math.sin(a), y: radius * Math.cos(a) };
}

/** Vier feste Punkte: Feldgrenzen am äußeren Rand des Doppelrings. */
export const ANCHORS: readonly { name: string; board: Point }[] = [
  { name: '5 | 20', board: onBoard(RADII.doubleOuter, -9) },
  { name: '13 | 6', board: onBoard(RADII.doubleOuter, 81) },
  { name: '17 | 3', board: onBoard(RADII.doubleOuter, 171) },
  { name: '8 | 11', board: onBoard(RADII.doubleOuter, 261) },
];

/** Lage der Scheibe im Bild: Bildposition der vier Ankerpunkte, in Reihenfolge von ANCHORS. */
export type Calibration = Point[];

export function defaultCalibration(width: number, height: number): Calibration {
  const scale = (Math.min(width, height) * 0.36) / RADII.doubleOuter;
  return ANCHORS.map(({ board }) => ({
    x: width / 2 + board.x * scale,
    y: height / 2 - board.y * scale,
  }));
}

export interface BoardMapping {
  toBoard: Homography;
  toImage: Homography;
}

export function boardMapping(calibration: Calibration): BoardMapping | null {
  const board = ANCHORS.map((a) => a.board);
  const toBoard = homography(calibration, board);
  const toImage = homography(board, calibration);
  return toBoard && toImage && { toBoard, toImage };
}

export const hitInImage = (mapping: BoardMapping, point: Point): Hit => {
  const { x, y } = project(mapping.toBoard, point);
  return hitAt(x, y);
};

/** Ring der Scheibe als Linienzug im Bild. */
export function ringInImage({ toImage }: BoardMapping, radius: number, steps = 72): Point[] {
  return Array.from({ length: steps + 1 }, (_, i) =>
    project(toImage, onBoard(radius, (i * 360) / steps)),
  );
}

export const spokeInImage = ({ toImage }: BoardMapping, degrees: number): [Point, Point] => [
  project(toImage, onBoard(RADII.outerBull, degrees)),
  project(toImage, onBoard(RADII.doubleOuter, degrees)),
];

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Bildausschnitt mit Scheibe, Zahlenring und etwas Rand für die Pfeile. */
export function boardCrop(mapping: BoardMapping, width: number, height: number): Rect {
  const points = ringInImage(mapping, 245);
  const clamp = (value: number, max: number) => Math.min(Math.max(value, 0), max);
  const xs = points.map((p) => clamp(p.x, width));
  const ys = points.map((p) => clamp(p.y, height));
  const x = Math.floor(Math.min(...xs));
  const y = Math.floor(Math.min(...ys));
  const crop = {
    x,
    y,
    width: Math.ceil(Math.max(...xs)) - x,
    height: Math.ceil(Math.max(...ys)) - y,
  };
  // Liegt die Ausrichtung völlig daneben, lieber das ganze Bild behalten.
  return crop.width < 50 || crop.height < 50 ? { x: 0, y: 0, width, height } : crop;
}
