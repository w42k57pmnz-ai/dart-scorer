import type { Calibration } from '../core/calibration';
import { detectBoard, snapBoard, type Detection } from '../core/detectBoard';
import { h } from './dom';

const SEARCH_SIDE = 900;

/**
 * Sucht die Ringe im Foto. Mit `near` rastet die Suche bevorzugt in der Nähe dieser Ausrichtung ein.
 * Läuft vollständig auf dem Gerät und braucht kein KI-Modell.
 */
export function findBoard(frame: HTMLCanvasElement, near?: Calibration): Detection | null {
  const scale = Math.min(1, SEARCH_SIDE / Math.max(frame.width, frame.height));
  const canvas = h('canvas', {
    width: Math.round(frame.width * scale),
    height: Math.round(frame.height * scale),
  });
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.imageSmoothingQuality = 'high';
  context.drawImage(frame, 0, 0, canvas.width, canvas.height);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  const resize = (points: Calibration, by: number) => points.map(({ x, y }) => ({ x: x * by, y: y * by }));
  const found = (near && snapBoard(pixels, resize(near, scale))) ?? detectBoard(pixels);
  return found && { ...found, calibration: resize(found.calibration, 1 / scale) };
}
