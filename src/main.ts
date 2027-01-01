import './style.css';
import type { GameConfig, GameState } from './core/game';
import { load, save } from './storage';
import { gameScreen } from './ui/gameScreen';
import { setupScreen } from './ui/setupScreen';
import { statsScreen } from './ui/statsScreen';
import { keepAwake } from './ui/wakeLock';

const data = load();
const app = document.getElementById('app')!;
const saveError = document.getElementById('save-error')!;

function persist(): void {
  saveError.hidden = save(data);
}

function show(screen: HTMLElement): void {
  app.replaceChildren(screen);
  window.scrollTo(0, 0);
}

function showSetup(): void {
  keepAwake(false);
  show(
    setupScreen({
      config: data.lastConfig,
      canResume: data.game !== null,
      onResume: showGame,
      onStart: start,
      onStats: () => show(statsScreen(data.history, showSetup)),
    }),
  );
}

function start(config: GameConfig): void {
  data.lastConfig = config;
  data.game = { config, darts: [] };
  persist();
  showGame();
}

function showGame(): void {
  if (!data.game) return showSetup();
  keepAwake(true);
  show(gameScreen({ game: data.game, onChange: persist, onPause: showSetup, onFinish: finish }));
}

function finish(state: GameState, rematch: boolean): void {
  const game = data.game;
  if (!game || state.winner === null) return;
  data.history.push({
    date: new Date().toISOString(),
    startScore: game.config.startScore,
    winner: state.players[state.winner].name,
    players: state.players.map(({ name, stats }) => ({ name, stats })),
  });
  data.game = null;
  if (rematch) {
    start(game.config);
  } else {
    persist();
    showSetup();
  }
}

if (data.game) showGame();
else showSetup();
