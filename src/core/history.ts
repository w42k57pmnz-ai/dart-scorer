import { emptyStats, type PlayerStats } from './game';

/** Zusammenfassung eines beendeten Spiels. */
export interface FinishedGame {
  date: string;
  startScore: number;
  winner: string;
  players: { name: string; stats: PlayerStats }[];
}

export interface PlayerTotals {
  name: string;
  games: number;
  wins: number;
  stats: PlayerStats;
}

const BEST_VALUES: ReadonlySet<keyof PlayerStats> = new Set(['highestVisit', 'bestCheckout']);

/** Fasst alle Spiele pro Spielername zusammen, meiste Spiele zuerst. */
export function totals(history: FinishedGame[]): PlayerTotals[] {
  const byName = new Map<string, PlayerTotals>();
  for (const game of history) {
    for (const { name, stats } of game.players) {
      const total = byName.get(name) ?? { name, games: 0, wins: 0, stats: emptyStats() };
      byName.set(name, total);
      total.games++;
      if (game.winner === name) total.wins++;
      for (const key of Object.keys(total.stats) as (keyof PlayerStats)[]) {
        total.stats[key] = BEST_VALUES.has(key)
          ? Math.max(total.stats[key], stats[key])
          : total.stats[key] + stats[key];
      }
    }
  }
  return [...byName.values()].sort((a, b) => b.games - a.games);
}
