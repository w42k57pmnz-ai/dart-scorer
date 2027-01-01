import { describe, expect, it } from 'vitest';
import { SEGMENTS } from '../src/core/board';
import { ANCHORS, boardCrop, boardMapping, defaultCalibration, hitInImage } from '../src/core/calibration';
import { homography, project } from '../src/core/homography';

// Schräge Ansicht von rechts unten, wie mit einem Stativ neben der Wurflinie.
const TILTED = [
  { x: 820, y: 700 },
  { x: 1710, y: 1120 },
  { x: 1240, y: 2230 },
  { x: 420, y: 1700 },
];
const at = (r: number, degrees: number) => {
  const a = (degrees * Math.PI) / 180;
  return { x: r * Math.sin(a), y: r * Math.cos(a) };
};

describe('homography', () => {
  it('bildet die vier Punkte aufeinander ab und ist umkehrbar', () => {
    const { toBoard, toImage } = boardMapping(TILTED)!;
    TILTED.forEach((p, i) => {
      const board = project(toBoard, p);
      expect(board.x).toBeCloseTo(ANCHORS[i].board.x, 6);
      expect(board.y).toBeCloseTo(ANCHORS[i].board.y, 6);
      const back = project(toImage, board);
      expect(back.x).toBeCloseTo(p.x, 6);
      expect(back.y).toBeCloseTo(p.y, 6);
    });
  });

  it('lehnt entartete Punkte ab', () => {
    const line = [0, 1, 2, 3].map((n) => ({ x: n, y: n }));
    expect(homography(line, ANCHORS.map((a) => a.board))).toBeNull();
  });
});

describe('hitInImage', () => {
  it('erkennt jedes Feld in der schrägen Ansicht', () => {
    const mapping = boardMapping(TILTED)!;
    const radii = { S: 130, D: 166, T: 103 };
    SEGMENTS.forEach((segment, i) => {
      for (const [ring, r] of Object.entries(radii)) {
        for (const offset of [-8, 0, 8]) {
          const image = project(mapping.toImage, at(r, i * 18 + offset));
          expect(hitInImage(mapping, image).label).toBe(`${ring}${segment}`);
        }
      }
    });
    expect(hitInImage(mapping, project(mapping.toImage, { x: 0, y: 0 })).label).toBe('BULL');
  });
});

describe('boardCrop', () => {
  it('umfasst die Scheibe und bleibt im Bild', () => {
    const mapping = boardMapping(defaultCalibration(2160, 3840))!;
    const crop = boardCrop(mapping, 2160, 3840);
    const radius = 2160 * 0.36;
    expect(crop.x).toBeGreaterThanOrEqual(0);
    expect(crop.x + crop.width).toBeLessThanOrEqual(2160);
    expect(crop.width).toBeGreaterThan(radius * 2);
    expect(crop.height).toBeLessThan(3840);
    expect(crop.height / crop.width).toBeCloseTo(1, 1);
  });
});
