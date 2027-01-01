import { MISS } from '../core/board';
import { advise } from '../core/checkout';
import { average, replay, type Game, type GameState } from '../core/game';
import { createBoard } from './boardView';
import { formatAverage, h } from './dom';
import { statsTable } from './statsScreen';

interface GameOptions {
  game: Game;
  /** Nach jeder Änderung, damit der Stand gesichert wird. */
  onChange(): void;
  onPause(): void;
  /** Die laufende Aufnahme per Foto eingeben. */
  onPhoto(): void;
  /** Spiel ist zu Ende und bestätigt. */
  onFinish(state: GameState, rematch: boolean): void;
}

function playerCard(state: GameState, index: number, showLegs: boolean): HTMLElement {
  const player = state.players[index];
  const active = index === state.current;
  return h(
    'li',
    { className: active ? 'player active' : 'player', ariaCurrent: active ? 'true' : null },
    h('span', { className: 'name' }, player.name),
    h('strong', {}, String(player.remaining)),
    showLegs && h('span', { className: 'detail' }, `Legs ${player.legs}`),
    h('span', { className: 'detail' }, `Ø ${formatAverage(average(player.stats))}`),
    h('span', { className: 'detail' }, player.lastVisit === null ? '–' : `Zuletzt ${player.lastVisit}`),
  );
}

export function gameScreen({ game, onChange, onPause, onPhoto, onFinish }: GameOptions): HTMLElement {
  const { config } = game;
  const players = h('ol', { className: `players count-${config.players.length}` });
  const visit = h('div', { className: 'visit' });
  const message = h('p', { className: 'message', role: 'status' });
  const undo = h('button', { type: 'button', className: 'secondary' }, 'Rückgängig');
  const miss = h('button', { type: 'button', className: 'secondary' }, 'Daneben');
  const photo = h('button', { type: 'button', className: 'secondary' }, 'Foto');
  const pause = h('button', { type: 'button', className: 'secondary' }, 'Menü');

  const add = (label: string) => {
    game.darts.push(label);
    changed();
  };
  const board = createBoard((hit) => add(hit.label));
  miss.addEventListener('click', () => add(MISS.label));
  pause.addEventListener('click', onPause);
  photo.addEventListener('click', onPhoto);
  const undoLast = () => {
    game.darts.pop();
    changed();
  };
  undo.addEventListener('click', undoLast);

  const playing = h(
    'div',
    { className: 'playing' },
    players,
    visit,
    message,
    board.element,
    h('div', { className: 'actions' }, undo, miss, photo, pause),
  );
  const root = h('main', { className: 'game' });

  function changed(): void {
    onChange();
    render();
  }

  function renderPlaying(state: GameState): void {
    const current = state.players[state.current];
    players.replaceChildren(...state.players.map((_, i) => playerCard(state, i, config.legsToWin > 1)));
    visit.replaceChildren(
      ...[0, 1, 2].map((i) => {
        const hit = state.visit[i];
        return h('span', { className: hit ? 'dart' : 'dart empty' }, hit ? (hit === MISS ? '0' : hit.label) : '·');
      }),
      h('span', { className: 'sum' }, `= ${state.visit.reduce((sum, hit) => sum + hit.score, 0)}`),
    );

    const advice = advise(current.remaining, 3 - state.visit.length, config.doubleOut);
    const way = advice.darts.map((hit) => hit.label).join(' → ');
    const eventPlayer = state.event && state.players[state.event.player].name;
    message.className = state.event ? 'message event' : `message ${advice.kind}`;
    message.replaceChildren(
      state.event?.type === 'bust' ? `${eventPlayer} hat überworfen. ` : '',
      state.event?.type === 'leg' ? `Leg für ${eventPlayer}! ` : '',
      `${advice.kind === 'checkout' ? 'Checkout' : 'Ziel'}: `,
      h('strong', {}, way),
    );
    board.setTarget(advice.darts[0].label);
    undo.disabled = game.darts.length === 0;
    root.replaceChildren(playing);
  }

  function renderResult(state: GameState, winner: number): void {
    const back = h('button', { type: 'button', className: 'secondary' }, 'Letzten Wurf zurücknehmen');
    back.addEventListener('click', undoLast);
    const rematch = h('button', { type: 'button' }, 'Revanche');
    rematch.addEventListener('click', () => onFinish(state, true));
    const done = h('button', { type: 'button', className: 'secondary' }, 'Zum Menü');
    done.addEventListener('click', () => onFinish(state, false));
    root.replaceChildren(
      h(
        'div',
        { className: 'page' },
        h('h1', { className: 'winner' }, `${state.players[winner].name} gewinnt!`),
        statsTable(
          state.players.map(({ name, stats, legs }) => ({ name, stats, extra: [['Legs', String(legs)]] })),
          config.doubleOut,
        ),
        rematch,
        done,
        back,
      ),
    );
  }

  function render(): void {
    const state = replay(game);
    if (state.winner === null) renderPlaying(state);
    else renderResult(state, state.winner);
  }

  render();
  return root;
}
