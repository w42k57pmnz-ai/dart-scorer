import type { Game, GameConfig } from './core/game';
import type { FinishedGame } from './core/history';
import type { SavedCalibration } from './ui/photoScreen';

const KEY = 'dart-scorer:v1';

export interface Saved {
  /** Laufendes Spiel, auch wenn die App zwischendurch geschlossen wurde. */
  game: Game | null;
  lastConfig: GameConfig;
  history: FinishedGame[];
  /** Lage der Scheibe im Kamerabild. */
  calibration: SavedCalibration | null;
  /** Selbstauslöser der Kamera. */
  timer: boolean;
}

const defaults = (): Saved => ({
  game: null,
  lastConfig: { players: ['Spieler 1', 'Spieler 2'], startScore: 501, doubleOut: true, legsToWin: 1 },
  history: [],
  calibration: null,
  timer: false,
});

export function load(): Saved {
  try {
    return { ...defaults(), ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
  } catch {
    return defaults();
  }
}

/** Liefert false, wenn das Gerät nicht speichern kann (z. B. Speicher voll). */
export function save(data: Saved): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}
