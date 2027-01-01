import { describe, expect, it } from 'vitest';
import { advise, checkout } from '../src/core/checkout';

const route = (remaining: number, darts = 3, doubleOut = true) =>
  checkout(remaining, darts, doubleOut)?.map((h) => h.label).join(' ') ?? null;

describe('checkout', () => {
  it('kennt genau die Reste, die mit drei Pfeilen nicht gehen', () => {
    const impossible = Array.from({ length: 180 }, (_, i) => i + 1).filter((n) => !checkout(n, 3));
    expect(impossible).toEqual([
      1, 159, 162, 163, 165, 166, 168, 169, 171, 172, 173, 174, 175, 176, 177, 178, 179, 180,
    ]);
  });

  it('kennt genau die Reste, die mit zwei Pfeilen gehen', () => {
    const possible = Array.from({ length: 60 }, (_, i) => i + 61).filter((n) => checkout(n, 2));
    expect(possible.filter((n) => n > 98)).toEqual([100, 101, 104, 107, 110]);
  });

  it('jeder Weg geht rechnerisch auf und endet auf Doppel', () => {
    for (let darts = 1; darts <= 3; darts++) {
      for (let n = 2; n <= 170; n++) {
        const way = checkout(n, darts);
        if (!way) continue;
        expect(way.length).toBeLessThanOrEqual(darts);
        expect(way.reduce((sum, h) => sum + h.score, 0)).toBe(n);
        expect(way.at(-1)!.multiplier).toBe(2);
      }
    }
  });

  it('schlägt die üblichen Wege vor', () => {
    expect(route(170)).toBe('T20 T20 BULL');
    expect(route(167)).toBe('T20 T19 BULL');
    expect(route(160)).toBe('T20 T20 D20');
    expect(route(100)).toBe('T20 D20');
    expect(route(60)).toBe('S20 D20');
    expect(route(40)).toBe('D20');
    expect(route(32)).toBe('D16');
  });

  it('nimmt Bull nur, wenn kein Pfeil mehr zum Stellen bleibt', () => {
    expect(route(50, 1)).toBe('BULL');
    expect(route(50, 2)).not.toContain('BULL');
  });

  it('beendet ohne Double Out auch mit Single oder Triple', () => {
    expect(route(20, 1, false)).toBe('S20');
    expect(route(180, 3, false)).toBe('T20 T20 T20');
  });
});

describe('advise', () => {
  it('punktet bei hohem Rest mit T20', () => {
    expect(advise(501, 3)).toMatchObject({ kind: 'setup', darts: [{ label: 'T20' }] });
    expect(advise(501, 1)).toMatchObject({ kind: 'setup', darts: [{ label: 'T20' }] });
  });

  it('stellt mit dem letzten Pfeil ein gutes Doppel', () => {
    const { kind, darts } = advise(45, 1);
    expect(kind).toBe('setup');
    expect([40, 32]).toContain(45 - darts[0].score);
  });

  it('nimmt beim Stellen Punkte mit', () => {
    expect(advise(99, 1).darts[0].label).toBe('S19');
  });

  it('schlägt nie einen Wurf vor, der überwirft', () => {
    for (let darts = 1; darts <= 3; darts++) {
      for (let n = 2; n <= 501; n++) {
        const advice = advise(n, darts);
        const rest = n - advice.darts.reduce((sum, h) => sum + h.score, 0);
        if (advice.kind === 'checkout') expect(rest).toBe(0);
        else expect(rest).toBeGreaterThan(1);
      }
    }
  });
});
