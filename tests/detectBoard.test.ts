import { describe, expect, it } from 'vitest';
import { RADII } from '../src/core/board';
import { ANCHORS, type Calibration } from '../src/core/calibration';
import { detectBoard, snapBoard, type Pixels } from '../src/core/detectBoard';
import { homography, project } from '../src/core/homography';

const WIDTH = 540;
const HEIGHT = 720;

/** Schräg gesehene Scheibe, die nicht in der Bildmitte hängt. */
const truth: Calibration = [
  { x: 265, y: 152 },
  { x: 432, y: 300 },
  { x: 312, y: 482 },
  { x: 128, y: 346 },
];

function picture(calibration: Calibration | null): Pixels {
  const data = new Uint8ClampedArray(WIDTH * HEIGHT * 4).fill(255);
  const toBoard = calibration && homography(calibration, ANCHORS.map((a) => a.board));
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      let color = [190, 175, 165];
      if (toBoard) {
        const p = project(toBoard, { x: x + 0.5, y: y + 0.5 });
        const r = Math.hypot(p.x, p.y);
        const field = Math.floor(((Math.atan2(p.x, p.y) * 180) / Math.PI + 369) / 18) % 2;
        const ring = (r > RADII.tripleInner && r < RADII.tripleOuter) || (r > RADII.doubleInner && r < RADII.doubleOuter);
        if (r < 225) color = [25, 25, 25];
        if (r < RADII.doubleOuter && field) color = [215, 190, 150];
        if (ring) color = field ? [30, 140, 60] : [190, 30, 40];
        if (r < RADII.outerBull) color = r < RADII.innerBull ? [190, 30, 40] : [30, 140, 60];
      }
      data.set(color, (y * WIDTH + x) * 4);
    }
  }
  return { data, width: WIDTH, height: HEIGHT };
}

const offBy = (calibration: Calibration) =>
  Math.max(...calibration.map((p, i) => Math.hypot(p.x - truth[i].x, p.y - truth[i].y)));

describe('Ringerkennung', () => {
  const board = picture(truth);

  it('findet eine schräg hängende Scheibe ohne Vorgabe', () => {
    const found = detectBoard(board)!;
    expect(found.score).toBeGreaterThan(0.8);
    expect(offBy(found.calibration)).toBeLessThan(1.5);
  });

  it('rastet grob gesetzte Punkte ein', () => {
    const rough = truth.map((p, i) => ({ x: p.x + (i % 2 ? 9 : -9), y: p.y + 8 }));
    expect(offBy(snapBoard(board, rough)!.calibration)).toBeLessThan(1.5);
  });

  it('meldet nichts, wenn keine Scheibe im Bild ist', () => {
    expect(detectBoard(picture(null))).toBeNull();
  });
});
