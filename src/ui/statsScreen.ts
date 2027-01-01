import { average, type PlayerStats } from '../core/game';
import { totals, type FinishedGame } from '../core/history';
import { formatAverage, h } from './dom';

interface Column {
  name: string;
  stats: PlayerStats;
  /** Zusätzliche Zeilen am Anfang, für alle Spalten gleich aufgebaut. */
  extra: [label: string, value: string][];
}

export function statsTable(columns: Column[], showDoubles = true): HTMLElement {
  const rows: [string, (stats: PlayerStats) => string][] = [
    ['Schnitt (3 Pfeile)', (s) => formatAverage(average(s))],
    ['Höchste Aufnahme', (s) => String(s.highestVisit)],
    ['180er', (s) => String(s.visits180)],
    ['Aufnahmen 140–179', (s) => String(s.visits140)],
    ['Aufnahmen 100–139', (s) => String(s.visits100)],
    ['Höchster Checkout', (s) => (s.bestCheckout ? String(s.bestCheckout) : '–')],
    ['Pfeile', (s) => String(s.darts)],
  ];
  if (showDoubles) {
    rows.splice(6, 0, [
      'Doppelquote',
      (s) =>
        s.doubleAttempts ? `${Math.round((s.doubleHits / s.doubleAttempts) * 100)} %` : '–',
    ]);
  }
  const line = (label: string, values: string[]) =>
    h('tr', {}, h('th', { scope: 'row' }, label), ...values.map((value) => h('td', {}, value)));

  return h(
    'div',
    { className: 'table-wrap' },
    h(
      'table',
      {},
      h(
        'thead',
        {},
        h('tr', {}, h('td', {}), ...columns.map(({ name }) => h('th', { scope: 'col' }, name))),
      ),
      h(
        'tbody',
        {},
        ...columns[0].extra.map(([label], i) => line(label, columns.map((c) => c.extra[i][1]))),
        ...rows.map(([label, value]) => line(label, columns.map((c) => value(c.stats)))),
      ),
    ),
  );
}

export function statsScreen(history: FinishedGame[], onBack: () => void): HTMLElement {
  const back = h('button', { type: 'button', className: 'secondary' }, 'Zurück');
  back.addEventListener('click', onBack);
  return h(
    'main',
    { className: 'page' },
    h('header', { className: 'bar' }, h('h1', {}, 'Statistik'), back),
    history.length === 0
      ? h('p', {}, 'Noch kein Spiel beendet. Nach dem ersten Spiel siehst du hier die Werte aller Spieler.')
      : statsTable(
          totals(history).map(({ name, games, wins, stats }) => ({
            name,
            stats,
            extra: [
              ['Spiele', String(games)],
              ['Siege', String(wins)],
            ],
          })),
        ),
  );
}
