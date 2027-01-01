import './style.css';
import { mountBoard } from './ui/boardView';
import { checkDevice } from './ui/deviceCheck';

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const hitOutput = byId('hit');
mountBoard(byId('board'), (hit) => {
  hitOutput.textContent = hit.score === 0 ? 'Daneben' : `${hit.label} · ${hit.score} Punkte`;
});

const checkButton = byId<HTMLButtonElement>('check');
checkButton.addEventListener('click', async () => {
  checkButton.disabled = true;
  try {
    const results = await checkDevice();
    byId('check-result').replaceChildren(
      ...results.map(({ name, ok, detail }) => {
        const item = document.createElement('li');
        item.textContent = `${ok ? '✓' : '✗'} ${name}: ${detail}`;
        return item;
      }),
    );
  } finally {
    checkButton.disabled = false;
  }
});
