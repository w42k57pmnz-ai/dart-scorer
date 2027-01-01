/**
 * Geometrie der Steeldartscheibe. Reine Logik ohne Browser-Abhängigkeit.
 * Koordinaten in mm, Ursprung im Bull, x nach rechts, y nach oben.
 */

/** Felder im Uhrzeigersinn, beginnend oben. */
export const SEGMENTS = [
  20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5,
] as const;

/**
 * Radien der Feldgrenzen in mm. Die Ringe sind im Lichten 8 mm breit, von Farbkante zu
 * Farbkante aber rund 10 mm (nachgemessen an Fotos einer Winmau Blade 6).
 */
export const RADII = {
  innerBull: 6.35,
  outerBull: 15.9,
  tripleInner: 97,
  tripleOuter: 107,
  doubleInner: 160,
  doubleOuter: 170,
} as const;

export type Radii = { readonly [K in keyof typeof RADII]: number };

export interface Hit {
  /** Feldzahl 1–20, 25 für Bull, 0 für daneben. */
  segment: number;
  multiplier: 0 | 1 | 2 | 3;
  score: number;
  /** Kurzform, z. B. "T20", "D16", "S5", "25", "BULL", "MISS". */
  label: string;
}

export const MISS: Hit = { segment: 0, multiplier: 0, score: 0, label: 'MISS' };
export const OUTER_BULL: Hit = { segment: 25, multiplier: 1, score: 25, label: '25' };
export const BULL: Hit = { segment: 25, multiplier: 2, score: 50, label: 'BULL' };

function segmentHit(segment: number, multiplier: 1 | 2 | 3): Hit {
  return {
    segment,
    multiplier,
    score: segment * multiplier,
    label: `${{ 1: 'S', 2: 'D', 3: 'T' }[multiplier]}${segment}`,
  };
}

/** Alle möglichen Treffer (ohne Fehlwurf), nach Kurzform. */
export const HITS: ReadonlyMap<string, Hit> = new Map(
  [
    ...SEGMENTS.flatMap((s) => ([1, 2, 3] as const).map((m) => segmentHit(s, m))),
    OUTER_BULL,
    BULL,
  ].map((hit) => [hit.label, hit]),
);

export function hitFromLabel(label: string): Hit | undefined {
  return label === MISS.label ? MISS : HITS.get(label);
}

/** `radii` erlaubt eine abweichend gezeichnete Scheibe, z. B. mit breiteren Ringen zum Antippen. */
export function hitAt(x: number, y: number, radii: Radii = RADII): Hit {
  const r = Math.hypot(x, y);
  if (r > radii.doubleOuter) return MISS;
  if (r <= radii.innerBull) return BULL;
  if (r <= radii.outerBull) return OUTER_BULL;

  // Winkel ab 12 Uhr im Uhrzeigersinn; jedes Feld ist 18° breit und um seine Mitte zentriert.
  const degrees = (Math.atan2(x, y) * 180) / Math.PI;
  const segment = SEGMENTS[Math.floor((degrees + 360 + 9) / 18) % 20];

  const multiplier =
    r >= radii.doubleInner ? 2 : r >= radii.tripleInner && r <= radii.tripleOuter ? 3 : 1;
  return segmentHit(segment, multiplier);
}
