import { describe, expect, it } from 'vitest';
import { hitAt, SEGMENTS } from '../src/core/board';

const at = (r: number, degrees: number) => {
  const a = (degrees * Math.PI) / 180;
  return hitAt(r * Math.sin(a), r * Math.cos(a)).label;
};

describe('hitAt', () => {
  it('erkennt Bull, Single Bull und Fehlwurf', () => {
    expect(at(0, 0)).toBe('BULL');
    expect(at(10, 45)).toBe('25');
    expect(at(171, 0)).toBe('MISS');
  });

  it('erkennt jedes Feld in allen Ringen', () => {
    SEGMENTS.forEach((segment, i) => {
      for (const offset of [-8.9, 0, 8.9]) {
        const angle = i * 18 + offset;
        expect(at(60, angle)).toBe(`S${segment}`);
        expect(at(103, angle)).toBe(`T${segment}`);
        expect(at(130, angle)).toBe(`S${segment}`);
        expect(at(166, angle)).toBe(`D${segment}`);
      }
    });
  });

  it('trennt Nachbarfelder an der Feldgrenze', () => {
    expect(at(103, 8.9)).toBe('T20');
    expect(at(103, 9.1)).toBe('T1');
    expect(at(103, -9.1)).toBe('T5');
  });

  it('trennt die Ringe an ihren Kanten', () => {
    expect([at(98.9, 0), at(99.1, 0), at(106.9, 0), at(107.1, 0)]).toEqual(['S20', 'T20', 'T20', 'S20']);
    expect([at(161.9, 0), at(162.1, 0), at(169.9, 0), at(170.1, 0)]).toEqual(['S20', 'D20', 'D20', 'MISS']);
  });

  it('berechnet die Punkte', () => {
    expect(hitAt(0, 103).score).toBe(60);
    expect(hitAt(0, 166).score).toBe(40);
    expect(hitAt(0, 0).score).toBe(50);
  });
});
