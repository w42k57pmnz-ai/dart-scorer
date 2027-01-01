import { HITS, type Hit } from './board';

export interface Advice {
  /** "checkout": Leg kann in dieser Aufnahme beendet werden. "setup": nächster sinnvoller Wurf. */
  kind: 'checkout' | 'setup';
  darts: Hit[];
}

interface Route {
  cost: number;
  darts: Hit[];
}

// Kosten sind ganzzahlige Schwierigkeitswerte: je kleiner, desto besser der Weg.
const DOUBLE_COST: Record<number, number> = {
  20: 0, 16: 0, 8: 4, 12: 5, 18: 6, 10: 6, 6: 8, 4: 9, 14: 9, 2: 12, 1: 20,
};

function throwCost({ segment, multiplier }: Hit): number {
  if (segment === 25) return multiplier === 2 ? 120 : 70;
  if (multiplier === 1) return 40;
  // Ein Doppel als Zwischenwurf ist schwer und bringt weniger als ein Triple.
  if (multiplier === 2) return 90;
  return 60 + (segment === 20 ? 0 : 2 + (20 - segment));
}

function finishCost(hit: Hit): number {
  if (hit.segment === 25 || hit.multiplier !== 2) return throwCost(hit);
  return 60 + (DOUBLE_COST[hit.segment] ?? 15);
}

// Höchster Wurf zuerst: Bei gleichwertigen Wegen wird so zuerst der große Wurf vorgeschlagen.
const BY_SCORE = [...HITS.values()].sort((a, b) => b.score - a.score || b.multiplier - a.multiplier);

const cache = new Map<string, Route | null>();

function bestRoute(remaining: number, dartsLeft: number, doubleOut: boolean): Route | null {
  if (dartsLeft < 1 || remaining < 1 || remaining > dartsLeft * 60) return null;
  const key = `${remaining}/${dartsLeft}/${doubleOut}`;
  const known = cache.get(key);
  if (known !== undefined) return known;

  let best: Route | null = null;
  for (const hit of BY_SCORE) {
    const rest = remaining - hit.score;
    let route: Route | null = null;
    if (rest === 0 && (!doubleOut || hit.multiplier === 2)) {
      route = { cost: finishCost(hit), darts: [hit] };
    } else if (rest > 0) {
      const next = bestRoute(rest, dartsLeft - 1, doubleOut);
      if (next) route = { cost: throwCost(hit) + next.cost, darts: [hit, ...next.darts] };
    }
    if (route && (!best || route.cost < best.cost)) best = route;
  }
  cache.set(key, best);
  return best;
}

/** Bester Weg, das Leg mit den restlichen Pfeilen zu beenden, oder null. */
export function checkout(remaining: number, dartsLeft: number, doubleOut = true): Hit[] | null {
  return bestRoute(remaining, dartsLeft, doubleOut)?.darts ?? null;
}

const T20 = HITS.get('T20')!;
const SINGLES = BY_SCORE.filter((h) => h.multiplier === 1 && h.segment <= 20);
const SETUP_HIGH = [...['T20', 'T19', 'T18', 'T17'].map((l) => HITS.get(l)!), ...SINGLES];

/** Vorschlag für die nächsten Würfe: Checkout, sonst ein Wurf, der einen guten Rest stellt. */
export function advise(remaining: number, dartsLeft: number, doubleOut = true): Advice {
  const route = checkout(remaining, dartsLeft, doubleOut);
  if (route) return { kind: 'checkout', darts: route };
  // Mit mehreren Pfeilen ist ein Rest ohne Checkout immer groß: einfach punkten.
  if (dartsLeft > 1) return { kind: 'setup', darts: [T20] };

  let best = T20;
  let bestCost = Infinity;
  for (const hit of remaining > 100 ? SETUP_HIGH : SINGLES) {
    const rest = remaining - hit.score;
    const next = bestRoute(rest, 3, doubleOut);
    if (!next) continue;
    // Der Rest zählt mit, damit bei ähnlich guten Wegen mehr Punkte mitgenommen werden.
    const cost = throwCost(hit) + next.cost + rest;
    if (cost < bestCost) {
      best = hit;
      bestCost = cost;
    }
  }
  return { kind: 'setup', darts: [best] };
}
