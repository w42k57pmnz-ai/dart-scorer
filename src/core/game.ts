import { hitFromLabel, MISS, type Hit } from './board';

export interface GameConfig {
  players: string[];
  startScore: number;
  doubleOut: boolean;
  legsToWin: number;
}

/** Ein Spiel ist nur seine Einstellung plus alle Würfe. Der Spielstand wird daraus berechnet. */
export interface Game {
  config: GameConfig;
  darts: string[];
}

export interface PlayerStats {
  darts: number;
  points: number;
  highestVisit: number;
  visits100: number;
  visits140: number;
  visits180: number;
  bestCheckout: number;
  doubleAttempts: number;
  doubleHits: number;
}

export interface PlayerState {
  name: string;
  remaining: number;
  legs: number;
  /** Punkte der letzten abgeschlossenen Aufnahme, null vor der ersten. */
  lastVisit: number | null;
  stats: PlayerStats;
}

export type GameEvent = { type: 'bust' | 'leg' | 'match'; player: number };

export interface GameState {
  players: PlayerState[];
  current: number;
  /** Würfe der laufenden Aufnahme. */
  visit: Hit[];
  leg: number;
  winner: number | null;
  /** Was der letzte Wurf ausgelöst hat. */
  event: GameEvent | null;
}

export const emptyStats = (): PlayerStats => ({
  darts: 0,
  points: 0,
  highestVisit: 0,
  visits100: 0,
  visits140: 0,
  visits180: 0,
  bestCheckout: 0,
  doubleAttempts: 0,
  doubleHits: 0,
});

export const average = ({ darts, points }: PlayerStats): number =>
  darts === 0 ? 0 : (points / darts) * 3;

/** Zählt als Wurf aufs Doppel: gerader Rest bis 40, oder 50 mit dem letzten Pfeil. */
function aimsAtDouble(remaining: number, dartsLeft: number): boolean {
  return (remaining <= 40 && remaining % 2 === 0) || (remaining === 50 && dartsLeft === 1);
}

export function replay({ config, darts }: Game): GameState {
  const state: GameState = {
    players: config.players.map((name) => ({
      name,
      remaining: config.startScore,
      legs: 0,
      lastVisit: null,
      stats: emptyStats(),
    })),
    current: 0,
    visit: [],
    leg: 0,
    winner: null,
    event: null,
  };
  for (const label of darts) {
    const hit = hitFromLabel(label);
    if (hit && state.winner === null) applyDart(state, config, hit);
  }
  return state;
}

/**
 * Trägt eine ganze Aufnahme ein und ersetzt dabei schon eingetippte Würfe dieser Aufnahme.
 * Fehlende Pfeile zählen als daneben. Endet die Aufnahme vorher (Sieg oder überworfen),
 * entfallen die übrigen Würfe.
 */
export function enterVisit(game: Game, hits: Hit[]): void {
  game.darts.length -= replay(game).visit.length;
  for (let i = 0; i < 3; i++) {
    game.darts.push((hits[i] ?? MISS).label);
    if (replay(game).visit.length === 0) return;
  }
}

function applyDart(state: GameState, config: GameConfig, hit: Hit): void {
  const player = state.players[state.current];
  const { stats } = player;
  const visitBefore = state.visit.reduce((sum, h) => sum + h.score, 0);
  const visitStart = player.remaining + visitBefore;
  const rest = player.remaining - hit.score;
  const finished = rest === 0 && (!config.doubleOut || hit.multiplier === 2);
  const bust = !finished && (rest <= 0 || (config.doubleOut && rest === 1));

  stats.darts++;
  if (config.doubleOut && (finished || aimsAtDouble(player.remaining, 3 - state.visit.length))) {
    stats.doubleAttempts++;
    if (finished) stats.doubleHits++;
  }
  state.visit.push(hit);
  state.event = null;

  if (bust) {
    stats.points -= visitBefore;
    player.remaining = visitStart;
    endVisit(state, 0);
    state.event = { type: 'bust', player: state.players.indexOf(player) };
    return;
  }

  stats.points += hit.score;
  player.remaining = rest;
  if (finished) {
    stats.bestCheckout = Math.max(stats.bestCheckout, visitStart);
    finishLeg(state, config, visitStart);
  } else if (state.visit.length === 3) {
    endVisit(state, visitBefore + hit.score);
  }
}

function recordVisit(player: PlayerState, points: number): void {
  const { stats } = player;
  player.lastVisit = points;
  stats.highestVisit = Math.max(stats.highestVisit, points);
  if (points === 180) stats.visits180++;
  else if (points >= 140) stats.visits140++;
  else if (points >= 100) stats.visits100++;
}

function endVisit(state: GameState, points: number): void {
  recordVisit(state.players[state.current], points);
  state.visit = [];
  state.current = (state.current + 1) % state.players.length;
}

function finishLeg(state: GameState, config: GameConfig, points: number): void {
  const index = state.current;
  const player = state.players[index];
  recordVisit(player, points);
  player.legs++;
  state.visit = [];
  if (player.legs >= config.legsToWin) {
    state.winner = index;
    state.event = { type: 'match', player: index };
    return;
  }
  state.leg++;
  // Der Anwurf wechselt mit jedem Leg.
  state.current = state.leg % state.players.length;
  for (const p of state.players) {
    p.remaining = config.startScore;
    p.lastVisit = null;
  }
  state.event = { type: 'leg', player: index };
}
