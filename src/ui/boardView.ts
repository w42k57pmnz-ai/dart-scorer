import { hitAt, SEGMENTS, type Hit, type Radii } from '../core/board';

const NS = 'http://www.w3.org/2000/svg';

/** Breitere Ringe als auf der echten Scheibe, damit man sie mit dem Finger trifft. */
const TOUCH_RADII: Radii = {
  innerBull: 17,
  outerBull: 36,
  tripleInner: 76,
  tripleOuter: 106,
  doubleInner: 138,
  doubleOuter: 170,
};
const NUMBER_RADIUS = 183;
const EDGE = 196;

function el(name: string, attrs: Record<string, string | number>): SVGElement {
  const node = document.createElementNS(NS, name);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
}

/** Punkt auf dem Kreis; Winkel in Grad ab 12 Uhr im Uhrzeigersinn, y im SVG nach unten. */
function polar(r: number, degrees: number): string {
  const a = (degrees * Math.PI) / 180;
  return `${(r * Math.sin(a)).toFixed(3)} ${(-r * Math.cos(a)).toFixed(3)}`;
}

function ring(inner: number, outer: number, from: number, to: number): string {
  return (
    `M${polar(outer, from)}A${outer} ${outer} 0 0 1 ${polar(outer, to)}` +
    `L${polar(inner, to)}A${inner} ${inner} 0 0 0 ${polar(inner, from)}Z`
  );
}

export interface BoardView {
  element: SVGSVGElement;
  /** Hebt das Feld hervor, auf das als Nächstes gezielt werden soll. */
  setTarget(label: string | null): void;
}

export function createBoard(onHit: (hit: Hit) => void): BoardView {
  const R = TOUCH_RADII;
  const svg = el('svg', {
    viewBox: `${-EDGE} ${-EDGE} ${EDGE * 2} ${EDGE * 2}`,
    role: 'img',
    'aria-label': 'Dartscheibe zum Antippen',
    class: 'board',
  }) as SVGSVGElement;
  svg.append(el('circle', { r: EDGE, class: 'surround' }));

  const field = (label: string, tone: string, shape: SVGElement) => {
    shape.setAttribute('class', tone);
    shape.dataset.field = label;
    svg.append(shape);
  };

  SEGMENTS.forEach((segment, i) => {
    const from = i * 18 - 9;
    const to = from + 18;
    const tone = i % 2 === 0 ? 'a' : 'b';
    field(`S${segment}`, `single-${tone}`, el('path', { d: ring(R.outerBull, R.tripleInner, from, to) }));
    field(`S${segment}`, `single-${tone}`, el('path', { d: ring(R.tripleOuter, R.doubleInner, from, to) }));
    field(`T${segment}`, `multi-${tone}`, el('path', { d: ring(R.tripleInner, R.tripleOuter, from, to) }));
    field(`D${segment}`, `multi-${tone}`, el('path', { d: ring(R.doubleInner, R.doubleOuter, from, to) }));
    const [x, y] = polar(NUMBER_RADIUS, i * 18).split(' ');
    const text = el('text', { x, y, class: 'number' });
    text.textContent = String(segment);
    svg.append(text);
  });
  field('25', 'multi-b', el('circle', { r: R.outerBull }));
  field('BULL', 'multi-a', el('circle', { r: R.innerBull }));

  // Die Markierung liegt als eigene Ebene oben, damit Nachbarfelder sie nicht überdecken.
  const overlay = el('g', { class: 'target' });
  svg.append(overlay);

  svg.addEventListener('click', (event) => {
    const matrix = svg.getScreenCTM();
    if (!matrix) return;
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    onHit(hitAt(p.x, -p.y, R));
  });

  return {
    element: svg,
    setTarget(label) {
      const shapes = label ? svg.querySelectorAll(`[data-field="${label}"]`) : [];
      overlay.replaceChildren(
        ...[...shapes].map((shape) => {
          const copy = shape.cloneNode() as SVGElement;
          copy.removeAttribute('class');
          delete copy.dataset.field;
          return copy;
        }),
      );
    },
  };
}
