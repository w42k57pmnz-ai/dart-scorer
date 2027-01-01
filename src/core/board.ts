/**
 * Geometrie der Steeldartscheibe. Reine Logik ohne Browser-Abhängigkeit.
 * Koordinaten in mm, Ursprung im Bull, x nach rechts, y nach oben.
 */

/** Felder im Uhrzeigersinn, beginnend oben. */
export const SEGMENTS = [
  20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5,
] as const;

/** Genormte Radien in mm. */
export const RADII = {
  innerBull: 6.35,
  outerBull: 15.9,
  tripleInner: 99,
  tripleOuter: 107,
  doubleInner: 162,
  doubleOuter: 170,
} as const;

export interface Hit {
  /** Feldzahl 1–20, 25 für Bull, 0 für daneben. */
  segment: number;
  multiplier: 0 | 1 | 2 | 3;
  score: number;
  /** Kurzform, z. B. "T20", "D16", "S5", "25", "BULL", "MISS". */
  label: string;
}

export function hitAt(x: number, y: number): Hit {
  const r = Math.hypot(x, y);
  if (r > RADII.doubleOuter) return { segment: 0, multiplier: 0, score: 0, label: 'MISS' };
  if (r <= RADII.innerBull) return { segment: 25, multiplier: 2, score: 50, label: 'BULL' };
  if (r <= RADII.outerBull) return { segment: 25, multiplier: 1, score: 25, label: '25' };

  // Winkel ab 12 Uhr im Uhrzeigersinn; jedes Feld ist 18° breit und um seine Mitte zentriert.
  const degrees = (Math.atan2(x, y) * 180) / Math.PI;
  const segment = SEGMENTS[Math.floor((degrees + 360 + 9) / 18) % 20];

  const multiplier =
    r >= RADII.doubleInner ? 2 : r >= RADII.tripleInner && r <= RADII.tripleOuter ? 3 : 1;
  return {
    segment,
    multiplier,
    score: segment * multiplier,
    label: `${{ 1: 'S', 2: 'D', 3: 'T' }[multiplier]}${segment}`,
  };
}
