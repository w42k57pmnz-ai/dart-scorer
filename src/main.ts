import './style.css';
import { enterVisit, type GameConfig, type GameState } from './core/game';
import { load, save } from './storage';
import { gameScreen } from './ui/gameScreen';
import { imagesScreen } from './ui/imagesScreen';
import { photoScreen, type PhotoOptions } from './ui/photoScreen';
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
      onImages: showImages,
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
  const game = data.game;
  show(
    gameScreen({
      game,
      onChange: persist,
      onPause: showSetup,
      onPhoto: () =>
        showPhoto({
          submitLabel: 'Punkte übernehmen',
          hint: 'Tippe nacheinander auf die Pfeilspitzen in der Scheibe. Was fehlt, zählt als daneben.',
          onClose: showGame,
          onSubmit(hits) {
            enterVisit(game, hits);
            persist();
            return false;
          },
        }),
      onFinish: finish,
    }),
  );
}

function showImages(): void {
  keepAwake(false);
  show(
    imagesScreen({
      onBack: showSetup,
      onCapture: () =>
        showPhoto({
          submitLabel: 'Bild speichern',
          hint: 'Tippe auf jede Pfeilspitze in der Scheibe. Auch Bilder ganz ohne Pfeile helfen.',
          onClose: showImages,
          onSubmit: () => true,
        }),
    }),
  );
}

function showPhoto(options: Omit<PhotoOptions, 'calibration' | 'onCalibration' | 'timer' | 'onTimer'>): void {
  keepAwake(true);
  show(
    photoScreen({
      ...options,
      calibration: data.calibration,
      timer: data.timer,
      onTimer(on) {
        data.timer = on;
        persist();
      },
      onCalibration(calibration) {
        data.calibration = calibration;
        persist();
      },
    }),
  );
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
