import type { GameConfig } from '../core/game';
import { checkDevice } from './deviceCheck';
import { h } from './dom';

const MAX_PLAYERS = 4;

interface SetupOptions {
  config: GameConfig;
  canResume: boolean;
  onResume(): void;
  onStart(config: GameConfig): void;
  onStats(): void;
  onImages(): void;
}

function choice(
  legend: string,
  name: string,
  options: [value: number, label: string][],
  selected: number,
): HTMLFieldSetElement {
  return h(
    'fieldset',
    {},
    h('legend', {}, legend),
    h(
      'div',
      { className: 'choices' },
      ...options.map(([value, label]) =>
        h(
          'label',
          {},
          h('input', { type: 'radio', name, value: String(value), defaultChecked: value === selected }),
          h('span', {}, label),
        ),
      ),
    ),
  );
}

function deviceCheck(): HTMLElement {
  const result = h('ul', { className: 'check-result', ariaLive: 'polite' });
  const button = h('button', { type: 'button', className: 'secondary' }, 'Gerät prüfen');
  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      const checks = await checkDevice();
      result.replaceChildren(
        ...checks.map(({ name, ok, detail }) => h('li', {}, `${ok ? '✓' : '✗'} ${name}: ${detail}`)),
      );
    } finally {
      button.disabled = false;
    }
  });
  return h(
    'details',
    {},
    h('summary', {}, 'Geräte-Check für die Kameraerkennung'),
    h(
      'p',
      {},
      'Prüft, ob Kamera und KI-Beschleunigung auf diesem Gerät funktionieren. Es wird kein Bild gespeichert oder gesendet.',
    ),
    button,
    result,
  );
}

export function setupScreen({ config, canResume, onResume, onStart, onStats, onImages }: SetupOptions): HTMLElement {
  const list = h('div', { className: 'players-edit' });
  const error = h('p', { className: 'error', role: 'alert' });
  const addButton = h('button', { type: 'button', className: 'secondary' }, 'Spieler hinzufügen');

  const inputs = () => [...list.querySelectorAll('input')];
  const refresh = () => {
    const all = inputs();
    addButton.hidden = all.length >= MAX_PLAYERS;
    all.forEach((input, i) => (input.ariaLabel = `Name Spieler ${i + 1}`));
    list.querySelectorAll('button').forEach((b) => (b.hidden = all.length === 1));
  };
  const addPlayer = (name: string) => {
    const remove = h('button', { type: 'button', className: 'secondary', ariaLabel: `${name} entfernen` }, '✕');
    const row = h(
      'div',
      { className: 'player-row' },
      h('input', { type: 'text', value: name, maxLength: 20, autocomplete: 'off', enterKeyHint: 'done' }),
      remove,
    );
    remove.addEventListener('click', () => {
      row.remove();
      refresh();
    });
    list.append(row);
    refresh();
  };
  config.players.forEach(addPlayer);
  addButton.addEventListener('click', () => {
    const taken = new Set(inputs().map((input) => input.value.trim()));
    let n = 1;
    while (taken.has(`Spieler ${n}`)) n++;
    addPlayer(`Spieler ${n}`);
  });

  const form = h(
    'form',
    {},
    h('fieldset', {}, h('legend', {}, 'Spieler'), list, addButton),
    choice('Punkte', 'startScore', [[301, '301'], [501, '501'], [701, '701']], config.startScore),
    choice('Gewonnene Legs zum Sieg', 'legsToWin', [[1, '1'], [2, '2'], [3, '3'], [5, '5']], config.legsToWin),
    choice('Beenden mit', 'doubleOut', [[1, 'Doppel'], [0, 'beliebigem Feld']], config.doubleOut ? 1 : 0),
    error,
    h('button', { type: 'submit' }, 'Neues Spiel starten'),
  );
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const players = inputs().map((input) => input.value.trim());
    if (players.some((name) => !name)) {
      error.textContent = 'Bitte gib jedem Spieler einen Namen.';
      return;
    }
    if (new Set(players).size < players.length) {
      error.textContent = 'Jeder Spieler braucht einen eigenen Namen.';
      return;
    }
    const data = new FormData(form);
    onStart({
      players,
      startScore: Number(data.get('startScore')),
      legsToWin: Number(data.get('legsToWin')),
      doubleOut: data.get('doubleOut') === '1',
    });
  });

  const stats = h('button', { type: 'button', className: 'secondary' }, 'Statistik');
  stats.addEventListener('click', onStats);
  const images = h('button', { type: 'button', className: 'secondary' }, 'Trainingsbilder für die KI');
  images.addEventListener('click', onImages);
  const resume = h('button', { type: 'button' }, 'Laufendes Spiel fortsetzen');
  resume.addEventListener('click', onResume);

  return h(
    'main',
    { className: 'page' },
    h('header', { className: 'bar' }, h('h1', {}, 'Dart Scorer'), stats),
    canResume && resume,
    form,
    images,
    deviceCheck(),
  );
}
