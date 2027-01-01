import { hitAt, RADII, SEGMENTS, type Hit } from '../core/board';

const NS = 'http://www.w3.org/2000/svg';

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

/** Zeichnet die Scheibe in mm und meldet jeden angetippten Treffer. */
export function mountBoard(host: HTMLElement, onHit: (hit: Hit) => void): void {
  const svg = el('svg', {
    viewBox: '-205 -205 410 410',
    role: 'img',
    'aria-label': 'Dartscheibe zum Antippen',
  }) as SVGSVGElement;
  svg.append(el('circle', { r: 203, class: 'surround' }));

  SEGMENTS.forEach((segment, i) => {
    const from = i * 18 - 9;
    const to = from + 18;
    const tone = i % 2 === 0 ? 'a' : 'b';
    svg.append(
      el('path', { d: ring(RADII.outerBull, RADII.doubleInner, from, to), class: `single-${tone}` }),
      el('path', { d: ring(RADII.tripleInner, RADII.tripleOuter, from, to), class: `multi-${tone}` }),
      el('path', { d: ring(RADII.doubleInner, RADII.doubleOuter, from, to), class: `multi-${tone}` }),
    );
    const [x, y] = polar(186, i * 18).split(' ');
    const text = el('text', { x, y, class: 'number' });
    text.textContent = String(segment);
    svg.append(text);
  });
  svg.append(
    el('circle', { r: RADII.outerBull, class: 'multi-b' }),
    el('circle', { r: RADII.innerBull, class: 'multi-a' }),
  );

  const marker = el('circle', { r: 4, class: 'marker', visibility: 'hidden' });
  svg.append(marker);

  svg.addEventListener('click', (event) => {
    const matrix = svg.getScreenCTM();
    if (!matrix) return;
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    marker.setAttribute('cx', String(p.x));
    marker.setAttribute('cy', String(p.y));
    marker.setAttribute('visibility', 'visible');
    onHit(hitAt(p.x, -p.y));
  });

  host.replaceChildren(svg);
}
