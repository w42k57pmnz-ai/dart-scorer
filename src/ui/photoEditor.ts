import { RADII, type Hit } from '../core/board';
import {
  ANCHORS,
  boardCrop,
  boardMapping,
  hitInImage,
  ringInImage,
  spokeInImage,
  type BoardMapping,
  type Calibration,
  type Rect,
} from '../core/calibration';
import type { Point } from '../core/homography';
import { h } from './dom';

export type EditorMode = 'align' | 'darts';
export type MarkedDart = { point: Point; hit: Hit };

interface EditorOptions {
  frame: HTMLCanvasElement;
  calibration: Calibration;
  onChange(): void;
}

const MAX_DARTS = 3;
const ACCENT = '#ffd23f';
const GRAB_RADIUS = 28;
const LOUPE_RADIUS = 92;
const LOUPE_ZOOM = 3.5;

/** Hellt nur dunkle Stellen auf, damit die Pfeilspitze auf schwarzen Feldern sichtbar wird. */
function liftShadows({ data }: ImageData): void {
  for (let i = 0; i < data.length; i += 4) {
    const light = 0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2];
    if (light >= 110) continue;
    const gain = 1 + 1.6 * (1 - light / 110);
    data[i] *= gain;
    data[i + 1] *= gain;
    data[i + 2] *= gain;
  }
}

/** Zeigt ein Foto, auf dem sich die Scheibe ausrichten und Pfeilspitzen markieren lassen. */
export class PhotoEditor {
  readonly element = h('canvas', { className: 'photo' });
  calibration: Calibration;
  mode: EditorMode = 'darts';
  private points: Point[] = [];
  private mapping: BoardMapping | null;
  private drag: { target: Point; offset: Point } | null = null;
  private readonly loupe = h('canvas');
  private readonly resize = new ResizeObserver(() => this.draw());

  constructor(private readonly options: EditorOptions) {
    this.calibration = options.calibration.map((p) => ({ ...p }));
    this.mapping = boardMapping(this.calibration);
    this.element.addEventListener('pointerdown', this.onDown);
    // iOS öffnet Lupe und Textmenü über Touch-Ereignisse, nicht über Pointer-Ereignisse.
    this.element.addEventListener('touchstart', (event) => event.preventDefault(), { passive: false });
    this.element.addEventListener('pointermove', this.onMove);
    this.element.addEventListener('pointerup', this.onUp);
    this.element.addEventListener('pointercancel', this.onUp);
    this.resize.observe(this.element);
  }

  get darts(): MarkedDart[] {
    const { mapping } = this;
    return mapping ? this.points.map((point) => ({ point, hit: hitInImage(mapping, point) })) : [];
  }

  get crop(): Rect {
    const { width, height } = this.options.frame;
    return this.mapping ? boardCrop(this.mapping, width, height) : { x: 0, y: 0, width, height };
  }

  setMode(mode: EditorMode): void {
    this.mode = mode;
    this.draw();
  }

  setCalibration(calibration: Calibration): void {
    this.calibration = calibration.map((p) => ({ ...p }));
    this.mapping = boardMapping(this.calibration);
    this.draw();
  }

  removeLast(): void {
    this.points.pop();
    this.draw();
  }

  destroy(): void {
    this.loupe.width = this.loupe.height = 0;
    this.resize.disconnect();
  }

  /** Umrechnung zwischen Bildpixeln und CSS-Pixeln der Anzeige. */
  private view() {
    const { frame } = this.options;
    const area =
      this.mode === 'align' ? { x: 0, y: 0, width: frame.width, height: frame.height } : this.crop;
    const { clientWidth, clientHeight } = this.element;
    const scale = Math.min(clientWidth / area.width, clientHeight / area.height);
    const left = (clientWidth - area.width * scale) / 2 - area.x * scale;
    const top = (clientHeight - area.height * scale) / 2 - area.y * scale;
    return {
      area,
      scale,
      toView: (p: Point): Point => ({ x: p.x * scale + left, y: p.y * scale + top }),
      toFrame: (p: Point): Point => ({ x: (p.x - left) / scale, y: (p.y - top) / scale }),
    };
  }

  private position(event: PointerEvent): Point {
    const box = this.element.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }

  private onDown = (event: PointerEvent): void => {
    if (!event.isPrimary) return;
    const { toView, toFrame } = this.view();
    const finger = this.position(event);
    const distance = (p: Point) => Math.hypot(toView(p).x - finger.x, toView(p).y - finger.y);
    const candidates = this.mode === 'align' ? this.calibration : this.points;
    const nearest = candidates.reduce<Point | null>(
      (best, p) => (!best || distance(p) < distance(best) ? p : best),
      null,
    );

    let target = nearest;
    if (this.mode === 'darts' && (!nearest || distance(nearest) > GRAB_RADIUS)) {
      if (this.points.length >= MAX_DARTS) return;
      target = toFrame(finger);
      this.points.push(target);
    }
    if (!target) return;
    // Vorhandene Punkte werden relativ verschoben, springen also nicht unter den Finger.
    const from = toFrame(finger);
    this.drag = { target, offset: { x: target.x - from.x, y: target.y - from.y } };
    this.element.setPointerCapture(event.pointerId);
    event.preventDefault();
    this.update();
  };

  private onMove = (event: PointerEvent): void => {
    if (!this.drag || !event.isPrimary) return;
    const { frame } = this.options;
    const p = this.view().toFrame(this.position(event));
    const { target, offset } = this.drag;
    target.x = Math.min(Math.max(p.x + offset.x, 0), frame.width);
    target.y = Math.min(Math.max(p.y + offset.y, 0), frame.height);
    this.update();
  };

  private onUp = (): void => {
    this.drag = null;
    this.update();
  };

  private update(): void {
    if (this.mode === 'align') this.mapping = boardMapping(this.calibration);
    this.draw();
    this.options.onChange();
  }

  private draw(): void {
    const { clientWidth: width, clientHeight: height } = this.element;
    const context = this.element.getContext('2d');
    if (!context || !width || !height) return;
    const density = Math.min(window.devicePixelRatio, 3);
    const pixelWidth = Math.round(width * density);
    const pixelHeight = Math.round(height * density);
    if (this.element.width !== pixelWidth) this.element.width = pixelWidth;
    if (this.element.height !== pixelHeight) this.element.height = pixelHeight;
    context.setTransform(density, 0, 0, density, 0, 0);
    context.clearRect(0, 0, width, height);

    const { area, scale, toView } = this.view();
    const origin = toView(area);
    context.drawImage(
      this.options.frame,
      area.x, area.y, area.width, area.height,
      origin.x, origin.y, area.width * scale, area.height * scale,
    );
    this.drawOverlay(context, toView);
    if (this.drag) this.drawLoupe(context, this.drag.target, toView, scale, width);
  }

  private drawOverlay(context: CanvasRenderingContext2D, toView: (p: Point) => Point): void {
    const aligning = this.mode === 'align';
    if (this.mapping) {
      context.beginPath();
      const lines = [
        ...Object.values(RADII).map((r) => ringInImage(this.mapping!, r)),
        ...Array.from({ length: 20 }, (_, i) => spokeInImage(this.mapping!, i * 18 + 9)),
      ];
      for (const line of lines) {
        line.map(toView).forEach((p, i) => (i ? context.lineTo(p.x, p.y) : context.moveTo(p.x, p.y)));
      }
      context.strokeStyle = ACCENT;
      context.globalAlpha = aligning ? 0.9 : 0.45;
      context.lineWidth = 1;
      context.stroke();
      context.globalAlpha = 1;
    }

    const marks = aligning
      ? this.calibration.map((point, i) => ({ point, text: ANCHORS[i].name }))
      : this.darts.map(({ point, hit }) => ({ point, text: hit.label }));
    context.font = '600 15px system-ui, sans-serif';
    context.textBaseline = 'middle';
    for (const { point, text } of marks) {
      const { x, y } = toView(point);
      context.beginPath();
      context.arc(x, y, 9, 0, Math.PI * 2);
      context.lineWidth = 4;
      context.strokeStyle = '#14181c';
      context.stroke();
      context.lineWidth = 2;
      context.strokeStyle = ACCENT;
      context.stroke();
      const textWidth = context.measureText(text).width;
      const textX = Math.min(x + 14, this.element.clientWidth - textWidth - 8);
      context.fillStyle = '#14181ccc';
      context.fillRect(textX - 4, y - 11, textWidth + 8, 22);
      context.fillStyle = '#f2efe6';
      context.fillText(text, textX, y);
    }
  }

  private drawLoupe(
    context: CanvasRenderingContext2D,
    target: Point,
    toView: (p: Point) => Point,
    scale: number,
    width: number,
  ): void {
    const p = toView(target);
    const r = Math.min(LOUPE_RADIUS, width * 0.24);
    // Über dem Finger; ist dort kein Platz, daneben statt darunter, wo die Hand sie verdecken würde.
    const above = p.y > r * 2 + 40;
    const beside = p.x > width * 0.4 ? r + 4 : width - r - 4;
    const x = above ? Math.min(Math.max(p.x, r + 4), width - r - 4) : beside;
    const y = above ? p.y - r - 36 : r + 4;
    const zoom = scale * LOUPE_ZOOM;
    const half = r / zoom;
    context.save();
    context.beginPath();
    context.arc(x, y, r, 0, Math.PI * 2);
    context.fillStyle = '#0b0d0f';
    context.fill();
    context.clip();
    const side = Math.round(r * 2 * Math.min(window.devicePixelRatio, 2));
    if (this.loupe.width !== side) this.loupe.width = this.loupe.height = side;
    const detail = this.loupe.getContext('2d', { willReadFrequently: true })!;
    detail.fillStyle = '#0b0d0f';
    detail.fillRect(0, 0, side, side);
    detail.drawImage(this.options.frame, target.x - half, target.y - half, half * 2, half * 2, 0, 0, side, side);
    const pixels = detail.getImageData(0, 0, side, side);
    liftShadows(pixels);
    detail.putImageData(pixels, 0, 0);
    context.drawImage(this.loupe, x - r, y - r, r * 2, r * 2);
    context.beginPath();
    context.moveTo(x - r, y);
    context.lineTo(x - 5, y);
    context.moveTo(x + 5, y);
    context.lineTo(x + r, y);
    context.moveTo(x, y - r);
    context.lineTo(x, y - 5);
    context.moveTo(x, y + 5);
    context.lineTo(x, y + r);
    context.strokeStyle = ACCENT;
    context.lineWidth = 1;
    context.stroke();
    context.restore();
    context.beginPath();
    context.arc(x, y, r, 0, Math.PI * 2);
    context.strokeStyle = '#f2efe6';
    context.lineWidth = 2;
    context.stroke();
  }
}
