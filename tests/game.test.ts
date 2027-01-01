import { describe, expect, it } from 'vitest';
import { average, replay, type GameConfig } from '../src/core/game';
import { totals } from '../src/core/history';

const base: GameConfig = { players: ['A', 'B'], startScore: 501, doubleOut: true, legsToWin: 1 };
const play = (darts: string, config: Partial<GameConfig> = {}) =>
  replay({ config: { ...base, ...config }, darts: darts.split(' ').filter(Boolean) });

describe('replay', () => {
  it('zieht Punkte ab und wechselt nach drei Pfeilen', () => {
    const s = play('T20 T20 T20 S5');
    expect(s.players[0]).toMatchObject({ remaining: 321, lastVisit: 180 });
    expect(s.players[1].remaining).toBe(496);
    expect(s.current).toBe(1);
    expect(s.visit.map((h) => h.label)).toEqual(['S5']);
    expect(s.players[0].stats.visits180).toBe(1);
  });

  it('setzt bei Überwerfen auf den Stand vor der Aufnahme zurück', () => {
    const s = play('S20 T20', { startScore: 61 });
    expect(s.players[0]).toMatchObject({ remaining: 61, lastVisit: 0 });
    expect(s.players[0].stats).toMatchObject({ points: 0, darts: 2 });
    expect(s.current).toBe(1);
    expect(s.event).toEqual({ type: 'bust', player: 0 });
  });

  it('wertet Rest 1 und Ende ohne Doppel bei Double Out als überworfen', () => {
    expect(play('S20 S19', { startScore: 40 }).event?.type).toBe('bust');
    expect(play('S20 S20', { startScore: 40 }).event?.type).toBe('bust');
    expect(play('S20 S19', { startScore: 40, doubleOut: false }).event).toBeNull();
    expect(play('S20 S20', { startScore: 40, doubleOut: false }).winner).toBe(0);
  });

  it('beendet das Spiel mit Doppel oder Bull und zählt den Checkout', () => {
    const s = play('T20 T20 BULL', { startScore: 170 });
    expect(s.winner).toBe(0);
    expect(s.players[0].stats).toMatchObject({ bestCheckout: 170, doubleAttempts: 1, doubleHits: 1 });
    expect(average(s.players[0].stats)).toBe(170);
  });

  it('wechselt den Anwurf pro Leg und zählt Legs', () => {
    const s = play('D20', { startScore: 40, legsToWin: 2 });
    expect(s).toMatchObject({ leg: 1, current: 1, winner: null, event: { type: 'leg', player: 0 } });
    expect(s.players.map((p) => p.remaining)).toEqual([40, 40]);
    expect(play('D20 MISS MISS MISS D20', { startScore: 40, legsToWin: 2 }).winner).toBe(0);
  });

  it('zählt Versuche aufs Doppel', () => {
    const s = play('MISS S20 D10', { startScore: 40 });
    expect(s.players[0].stats).toMatchObject({ doubleAttempts: 3, doubleHits: 1 });
  });

  it('spielt auch allein', () => {
    const s = play('T20 T20 T20 T20', { players: ['A'] });
    expect(s.current).toBe(0);
    expect(s.players[0].remaining).toBe(261);
  });
});

describe('totals', () => {
  it('summiert Spiele und behält Bestwerte', () => {
    const one = play('T20 T20 BULL', { startScore: 170 });
    const two = play('D20', { startScore: 40 });
    const [a, b] = totals(
      [one, two].map((s) => ({ date: '', startScore: 0, winner: 'A', players: s.players })),
    );
    expect(a).toMatchObject({ name: 'A', games: 2, wins: 2 });
    expect(a.stats).toMatchObject({ points: 210, darts: 4, bestCheckout: 170 });
    expect(b).toMatchObject({ name: 'B', games: 2, wins: 0 });
  });
});
