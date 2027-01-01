import { RADII } from './board';
import { ANCHORS, type Calibration } from './calibration';
import { homography, type Homography, type Point } from './homography';

/** Bilddaten wie ImageData: RGBA, 8 Bit. */
export interface Pixels {
  data: Uint8ClampedArray | Uint8Array;
  width: number;
  height: number;
}

export interface Detection {
  calibration: Calibration;
  /** Übereinstimmung mit der Scheibe, 1 wäre perfekt. */
  score: number;
}

/** Ab dieser Übereinstimmung gilt die Scheibe als gefunden. */
export const MIN_SCORE = 0.45;

/** Farbkarte: +1 rot, −1 grün, 0 alles andere. `scale` rechnet in Bildpixel zurück. */
interface ColorMap {
  values: Float32Array;
  width: number;
  height: number;
  scale: number;
}

const ramp = (value: number, from: number, to: number) =>
  Math.min(1, Math.max(0, (value - from) / (to - from)));

function colorMap({ data, width, height }: Pixels): ColorMap {
  const values = new Float32Array(width * height);
  for (let i = 0, p = 0; i < values.length; i++, p += 4) {
    const r = data[p];
    const g = data[p + 1];
    const b = data[p + 2];
    const max = Math.max(r, g, b);
    if (max < 35) continue;
    if (max === r) values[i] = ramp((r - Math.max(g, b)) / max, 0.3, 0.55);
    else if (max === g) values[i] = -ramp((g - Math.max(r, b)) / max, 0.12, 0.35);
  }
  return { values, width, height, scale: 1 };
}

function half(map: ColorMap): ColorMap {
  const width = map.width >> 1;
  const height = map.height >> 1;
  const values = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * 2 * map.width + x * 2;
      values[y * width + x] =
        (map.values[i] + map.values[i + 1] + map.values[i + map.width] + map.values[i + map.width + 1]) / 4;
    }
  }
  return { values, width, height, scale: map.scale * 2 };
}

/** Prüfpunkt auf der Scheibe: `want` ist die erwartete Farbe, 0 heißt weder rot noch grün. */
interface Sample {
  x: number;
  y: number;
  want: number;
  weight: number;
}

function samples(inset: number): Sample[] {
  const list: Sample[] = [];
  const add = (r: number, degrees: number, want: number) => {
    const a = (degrees * Math.PI) / 180;
    list.push({ x: r * Math.sin(a), y: r * Math.cos(a), want, weight: 0 });
  };
  const { tripleInner, tripleOuter, doubleInner, doubleOuter, outerBull } = RADII;
  for (let i = 0; i < 20; i++) {
    const color = i % 2 === 0 ? 1 : -1;
    for (const offset of [-8, -4, 0, 4, 8]) {
      const angle = i * 18 + offset;
      for (const [inner, outer] of [[tripleInner, tripleOuter], [doubleInner, doubleOuter]]) {
        add(inner + inset, angle, color);
        add((inner + outer) / 2, angle, color);
        add(outer - inset, angle, color);
        add(inner - inset, angle, 0);
        add(outer + inset, angle, 0);
      }
      add(60, angle, 0);
      add(133, angle, 0);
    }
    add(outerBull - 4, i * 18, -1);
    add(outerBull + 4, i * 18, 0);
  }
  const colored = list.filter((s) => s.want !== 0).length;
  for (const s of list) s.weight = s.want ? s.want / colored : -0.6 / (list.length - colored);
  return list;
}

function rate({ values, width, height, scale }: ColorMap, m: Homography, points: Sample[]): number {
  let sum = 0;
  for (const { x, y, want, weight } of points) {
    const w = m[6] * x + m[7] * y + m[8];
    const u = (m[0] * x + m[1] * y + m[2]) / w / scale - 0.5;
    const v = (m[3] * x + m[4] * y + m[5]) / w / scale - 0.5;
    const x0 = Math.floor(u);
    const y0 = Math.floor(v);
    if (!(x0 >= 0 && y0 >= 0 && x0 < width - 1 && y0 < height - 1)) continue;
    const fx = u - x0;
    const fy = v - y0;
    const i = y0 * width + x0;
    const value =
      (values[i] * (1 - fx) + values[i + 1] * fx) * (1 - fy) +
      (values[i + width] * (1 - fx) + values[i + width + 1] * fx) * fy;
    sum += weight * (want ? value : Math.abs(value));
  }
  return sum;
}

const BOARD_ANCHORS = ANCHORS.map((a) => a.board);

/** Nelder-Mead: verbessert die acht Koordinaten der Ankerpunkte schrittweise. */
function refine(map: ColorMap, start: Calibration, points: Sample[], step: number, rounds: number): Detection {
  const cost = (p: number[]) => {
    const m = homography(toPoints(p), BOARD_ANCHORS) && homography(BOARD_ANCHORS, toPoints(p));
    return m ? -rate(map, m, points) : 1;
  };
  const origin = start.flatMap(({ x, y }) => [x, y]);
  const n = origin.length;
  const simplex = [origin, ...origin.map((_, i) => origin.map((v, j) => (i === j ? v + step : v)))].map(
    (p) => ({ p, c: cost(p) }),
  );
  for (let round = 0; round < rounds; round++) {
    simplex.sort((a, b) => a.c - b.c);
    const worst = simplex[n];
    if (worst.c - simplex[0].c < 1e-5) break;
    const center = origin.map((_, j) => simplex.slice(0, n).reduce((s, v) => s + v.p[j], 0) / n);
    const move = (t: number) => {
      const p = center.map((c, j) => c + t * (worst.p[j] - c));
      return { p, c: cost(p) };
    };
    const reflected = move(-1);
    if (reflected.c < simplex[0].c) {
      const expanded = move(-2);
      simplex[n] = expanded.c < reflected.c ? expanded : reflected;
    } else if (reflected.c < simplex[n - 1].c) {
      simplex[n] = reflected;
    } else {
      const contracted = move(reflected.c < worst.c ? -0.5 : 0.5);
      if (contracted.c < Math.min(worst.c, reflected.c)) {
        simplex[n] = contracted;
      } else {
        for (let i = 1; i <= n; i++) {
          const p = simplex[i].p.map((v, j) => (v + simplex[0].p[j]) / 2);
          simplex[i] = { p, c: cost(p) };
        }
      }
    }
  }
  simplex.sort((a, b) => a.c - b.c);
  return { calibration: toPoints(simplex[0].p), score: -simplex[0].c };
}

const toPoints = (p: number[]): Point[] =>
  [0, 2, 4, 6].map((i) => ({ x: p[i], y: p[i + 1] }));

/** Kreis und leicht bis deutlich gestauchte Ellipsen: [Stauchung, Richtung in Grad]. */
const SHAPES: [number, number][] = [
  [1, 0],
  ...[0.86, 0.72].flatMap((squash) => [0, 45, 90, 135].map((turn): [number, number] => [squash, turn])),
];

/**
 * Sucht im ganzen Bild nach zwei farbigen Ringen mit farblosen Flächen dazwischen und daneben.
 * `map` enthält die Farbstärke ohne Vorzeichen, `signed` unterscheidet Rot und Grün.
 */
function searchRings(map: ColorMap, signed: ColorMap): Calibration[] {
  const { values, width, height, scale } = map;
  const found: { cx: number; cy: number; matrix: number[]; radius: number; score: number }[] = [];
  const steps = 20;
  const radii: [mm: number, weight: number][] = [[165, 1], [102, 1], [133, -1], [60, -0.6], [180, -0.4]];
  const total = radii.reduce((sum, [, weight]) => sum + Math.max(0, weight), 0) * steps;

  for (let radius = Math.min(width, height) * 0.62; radius > Math.min(width, height) * 0.17; radius /= 1.09) {
    for (const [squash, turn] of SHAPES) {
      const t = (turn * Math.PI) / 180;
      const [c, n] = [Math.cos(t), Math.sin(t)];
      // Staucht entlang der Richtung `turn`.
      const matrix = [c * c * squash + n * n, c * n * (squash - 1), n * n * squash + c * c];
      const points = radii.flatMap(([mm, weight]) =>
        Array.from({ length: steps }, (_, i) => {
          // Feldmitten, damit Farbwechsel an den Feldgrenzen nicht stören.
          const a = (i * 2 * Math.PI) / steps;
          const r = (mm / RADII.doubleOuter) * radius;
          const [x, y] = [r * Math.cos(a), r * Math.sin(a)];
          return { dx: matrix[0] * x + matrix[1] * y, dy: matrix[1] * x + matrix[2] * y, weight };
        }),
      );
      const stride = Math.max(1, radius * 0.06);
      const margin = radius * 0.8;
      for (let cy = margin; cy < height - margin; cy += stride) {
        for (let cx = margin; cx < width - margin; cx += stride) {
          let score = 0;
          for (const { dx, dy, weight } of points) {
            const x = (cx + dx) | 0;
            const y = (cy + dy) | 0;
            if (x >= 0 && y >= 0 && x < width && y < height) score += weight * values[y * width + x];
          }
          score /= total;
          if (score > 0.12) found.push({ cx, cy, matrix, radius, score });
        }
      }
    }
  }

  found.sort((a, b) => b.score - a.score);
  const distinct: typeof found = [];
  for (const f of found) {
    const known = distinct.some(
      (d) => Math.hypot(d.cx - f.cx, d.cy - f.cy) < d.radius * 0.12 && Math.abs(d.radius / f.radius - 1) < 0.12,
    );
    if (!known) distinct.push(f);
    if (distinct.length === 8) break;
  }

  const rough = samples(4);
  return distinct.map(({ cx, cy, matrix, radius }) => {
    const mm = (radius * scale) / RADII.doubleOuter;
    let best: Calibration = [];
    let bestScore = -Infinity;
    // 36° weiter sähen die Farben gleich aus. Die 20 muss deshalb ungefähr oben sein.
    for (let angle = -18; angle < 18; angle += 2) {
      const cos = Math.cos((angle * Math.PI) / 180) * mm;
      const sin = Math.sin((angle * Math.PI) / 180) * mm;
      const calibration = BOARD_ANCHORS.map(({ x, y }) => {
        const u = cos * x + sin * y;
        const v = sin * x - cos * y;
        return {
          x: cx * scale + matrix[0] * u + matrix[1] * v,
          y: cy * scale + matrix[1] * u + matrix[2] * v,
        };
      });
      const m = homography(BOARD_ANCHORS, calibration);
      const score = m ? rate(signed, m, rough) : -Infinity;
      if (score > bestScore) [best, bestScore] = [calibration, score];
    }
    return best;
  });
}

const size = (c: Calibration) => Math.hypot(c[0].x - c[2].x, c[0].y - c[2].y);

/** Dieselbe Scheibe perspektivisch in acht Richtungen gekippt: eine Seite näher, die andere ferner. */
function tilted(start: Calibration): Calibration[] {
  const cx = start.reduce((sum, p) => sum + p.x, 0) / 4;
  const cy = start.reduce((sum, p) => sum + p.y, 0) / 4;
  const radius = size(start) / 2;
  return Array.from({ length: 8 }, (_, i) => {
    const [c, n] = [Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4)];
    return start.map(({ x, y }) => {
      const w = 1 + (0.15 * ((x - cx) * c + (y - cy) * n)) / radius;
      return { x: cx + (x - cx) / w, y: cy + (y - cy) / w };
    });
  });
}

/** Verschiebt eine ungefähre Ausrichtung auf die nächstgelegenen Ringe. */
function snapOn(levels: ColorMap[], start: Calibration): Detection {
  const pixelsPerMm = size(start) / 340;
  // Grob beginnen (fängt größere Abweichungen ein), dann auf der feinsten Karte genau werden.
  const coarse = levels.findLast((l) => l.scale <= pixelsPerMm * 5) ?? levels[0];
  const fine = levels.findLast((l) => l.scale <= pixelsPerMm * 1.2) ?? levels[0];
  const first = refine(coarse, start, samples(4), pixelsPerMm * 9, 260);
  const second = refine(fine, first.calibration, samples(2.5), pixelsPerMm * 3, 260);
  return refine(fine, second.calibration, samples(1.6), pixelsPerMm * 1, 260);
}

function pyramid(pixels: Pixels): ColorMap[] {
  const levels = [colorMap(pixels)];
  while (Math.max(levels.at(-1)!.width, levels.at(-1)!.height) > 260) levels.push(half(levels.at(-1)!));
  return levels;
}

/** Findet die Scheibe ohne Vorwissen. null, wenn nichts Passendes im Bild ist. */
export function detectBoard(pixels: Pixels): Detection | null {
  const levels = pyramid(pixels);
  let strength: ColorMap = { ...levels[0], values: levels[0].values.map(Math.abs) };
  while (strength.scale < levels.at(-1)!.scale) strength = half(strength);

  let best: Detection | null = null;
  const attempt = (start: Calibration): boolean => {
    const found = snapOn(levels, start);
    if (!best || found.score > best.score) best = found;
    return best.score > 0.75;
  };
  const starts = searchRings(strength, levels.at(-1)!);
  // Erst ohne Perspektive; nah und schräg aufgenommene Fotos brauchen eine gekippte Vorgabe.
  if (!starts.some(attempt)) starts.slice(0, 3).some((start) => tilted(start).some(attempt));
  best = best as Detection | null;
  return best && best.score >= MIN_SCORE ? best : null;
}

/** Lässt von Hand grob gesetzte Punkte auf den Ringen einrasten. */
export function snapBoard(pixels: Pixels, calibration: Calibration): Detection | null {
  const found = snapOn(pyramid(pixels), calibration);
  return found.score >= MIN_SCORE ? found : null;
}
