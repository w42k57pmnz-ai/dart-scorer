import type { Hit } from '../core/board';
import { boardMapping, defaultCalibration, type Calibration } from '../core/calibration';
import { addImage } from '../imageStore';
import { cameraErrorText, closeCamera, openCamera } from './camera';
import { h } from './dom';
import { findBoard } from './findBoard';
import { PhotoEditor } from './photoEditor';

/** Zuletzt benutzte Ausrichtung samt Bildgröße, für die sie gilt. */
export interface SavedCalibration {
  width: number;
  height: number;
  points: Calibration;
}

export interface PhotoOptions {
  calibration: SavedCalibration | null;
  /** Selbstauslöser, damit das Stativ nach dem Antippen ausschwingen kann. */
  timer: boolean;
  onTimer(on: boolean): void;
  /** Beschriftung des Übernehmen-Knopfs. */
  submitLabel: string;
  /** Hinweis, solange noch kein Pfeil markiert ist (höchstens zwei Zeilen). */
  hint: string;
  onCalibration(calibration: SavedCalibration): void;
  /** Markierte Treffer in Reihenfolge; danach bleibt der Bildschirm offen, wenn true zurückkommt. */
  onSubmit(hits: Hit[]): boolean;
  onClose(): void;
}

const TIMER_SECONDS = 2;
const MAX_SIDE = 1920;
/** Ab dieser Übereinstimmung geht es ohne Nachfrage gleich zu den Pfeilen. */
const SURE_SCORE = 0.6;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function storePhoto(frame: HTMLCanvasElement, editor: PhotoEditor): Promise<boolean> {
  const { crop, darts, calibration } = editor;
  const scale = Math.min(1, MAX_SIDE / Math.max(crop.width, crop.height));
  const canvas = h('canvas', {
    width: Math.round(crop.width * scale),
    height: Math.round(crop.height * scale),
  });
  canvas
    .getContext('2d')!
    .drawImage(frame, crop.x, crop.y, crop.width, crop.height, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.88));
  if (!blob) throw new Error('Bild konnte nicht erzeugt werden');
  const local = ({ x, y }: { x: number; y: number }) => ({ x: (x - crop.x) * scale, y: (y - crop.y) * scale });
  const createdAt = new Date().toISOString();
  return addImage({
    id: `${createdAt.replace(/\D/g, '').slice(0, 17)}-${crypto.randomUUID().slice(0, 4)}`,
    createdAt,
    blob,
    width: canvas.width,
    height: canvas.height,
    anchors: calibration.map(local),
    darts: darts.map(({ point, hit }) => ({ ...local(point), label: hit.label })),
    exported: false,
  });
}

export function photoScreen(options: PhotoOptions): HTMLElement {
  let saved = options.calibration;
  let timer = options.timer;
  let stream: MediaStream | null = null;
  let closed = false;
  let notice = '';

  const root = h('main', { className: 'camera' });

  const close = () => {
    closed = true;
    closeCamera(stream);
    document.removeEventListener('visibilitychange', onVisibility);
    options.onClose();
  };
  const cancelButton = () => {
    const button = h('button', { type: 'button', className: 'secondary' }, 'Zurück');
    button.addEventListener('click', close);
    return button;
  };

  async function showLive(): Promise<void> {
    const message = h('p', { className: 'message', role: 'status' }, notice || 'Kamera wird geöffnet …');
    const shoot = h('button', { type: 'button', disabled: true }, 'Foto aufnehmen');
    const video = h('video', { muted: true, playsInline: true, autoplay: true, className: 'photo' });
    const timerBox = h('input', { type: 'checkbox', checked: timer });
    timerBox.addEventListener('change', () => {
      timer = timerBox.checked;
      options.onTimer(timer);
    });
    const timerRow = h('label', { className: 'check' }, timerBox, 'Selbstauslöser (fürs Stativ)');
    root.replaceChildren(video, message, timerRow, h('div', { className: 'actions two' }, cancelButton(), shoot));
    try {
      if (!stream?.active) {
        const next = await openCamera();
        if (closed) return closeCamera(next);
        stream = next;
      }
      video.srcObject = stream;
      await video.play();
    } catch (error) {
      if (!closed) message.textContent = `${cameraErrorText(error)}. Erlaube die Kamera und öffne den Bildschirm neu.`;
      return;
    }
    message.textContent = `${notice} Die ganze Scheibe muss im Bild sein.`.trim();
    notice = '';
    shoot.disabled = false;
    shoot.addEventListener('click', async () => {
      shoot.disabled = true;
      for (let s = timer ? TIMER_SECONDS : 0; s > 0; s--) {
        message.textContent = `Handy loslassen … Foto in ${s}`;
        await sleep(1000);
      }
      if (closed || !video.videoWidth) return;
      const frame = h('canvas', { width: video.videoWidth, height: video.videoHeight });
      frame.getContext('2d')!.drawImage(video, 0, 0);
      showEditor(frame);
    });
  }

  function showEditor(frame: HTMLCanvasElement): void {
    const found = findBoard(frame);
    const known = saved?.width === frame.width && saved.height === frame.height ? saved.points : null;
    const message = h('p', { className: 'message', role: 'status' });
    const undo = h('button', { type: 'button', className: 'secondary' }, 'Punkt entfernen');
    const auto = h('button', { type: 'button', className: 'secondary wide' }, 'Automatisch ausrichten');
    const align = h('button', { type: 'button', className: 'secondary' }, 'Scheibe ausrichten');
    const retake = h('button', { type: 'button', className: 'secondary' }, 'Neues Foto');
    const submit = h('button', { type: 'button' });
    const editor = new PhotoEditor({
      frame,
      calibration: found?.calibration ?? known ?? defaultCalibration(frame.width, frame.height),
      onChange: refresh,
    });
    let alignText = found
      ? 'Scheibe gefunden. Liegen die gelben Linien auf den Drähten?'
      : 'Scheibe nicht erkannt. Zieh die vier Punkte grob auf den Doppelring, dann automatisch ausrichten.';
    const leave = () => {
      editor.destroy();
      // Gibt den Speicher des 4K-Fotos sofort frei, statt auf das Aufräumen zu warten.
      frame.width = frame.height = 0;
    };

    function keepCalibration(): void {
      saved = { width: frame.width, height: frame.height, points: editor.calibration.map((p) => ({ ...p })) };
      options.onCalibration(saved);
    }

    function refresh(): void {
      const aligning = editor.mode === 'align';
      const labels = editor.darts.map(({ hit }) => hit.label).join('  ');
      message.textContent = aligning
        ? alignText
        : labels || options.hint;
      auto.hidden = !aligning;
      undo.hidden = align.hidden = aligning;
      undo.disabled = editor.darts.length === 0;
      submit.textContent = aligning ? 'Linien passen' : options.submitLabel;
      submit.disabled = aligning && !boardMapping(editor.calibration);
    }

    undo.addEventListener('click', () => {
      editor.removeLast();
      refresh();
    });
    auto.addEventListener('click', () => {
      const snapped = findBoard(frame, editor.calibration);
      if (snapped) editor.setCalibration(snapped.calibration);
      alignText = snapped
        ? 'Ausgerichtet. Liegen die gelben Linien auf den Drähten?'
        : 'Keine Ringe gefunden. Zieh die Punkte genau auf den äußeren Draht des Doppelrings.';
      refresh();
    });
    align.addEventListener('click', () => {
      alignText = 'Zieh die vier Punkte grob an ihren Platz, dann automatisch ausrichten.';
      editor.setMode('align');
      refresh();
    });
    retake.addEventListener('click', () => {
      leave();
      void showLive();
    });
    submit.addEventListener('click', async () => {
      if (editor.mode === 'align') {
        keepCalibration();
        editor.setMode('darts');
        return refresh();
      }
      submit.disabled = true;
      const hits = editor.darts.map(({ hit }) => hit);
      try {
        notice = (await storePhoto(frame, editor))
          ? 'Bild gespeichert.'
          : 'Bildspeicher voll, Bild nicht gespeichert.';
      } catch {
        notice = 'Bild konnte nicht gespeichert werden.';
      }
      leave();
      if (options.onSubmit(hits)) void showLive();
      else close();
    });

    // Nur bei sicher erkannter Scheibe gleich zu den Pfeilen, sonst das ganze Foto prüfen lassen:
    // Die letzte Ausrichtung passt nicht mehr, sobald sich das Handy bewegt hat.
    if (found && found.score >= SURE_SCORE) keepCalibration();
    else editor.setMode('align');
    refresh();
    root.replaceChildren(
      editor.element,
      message,
      h('div', { className: 'actions two' }, auto, undo, align, retake, submit),
    );
  }

  // Im Hintergrund beendet iOS die Kamera; beim Zurückkommen neu öffnen.
  const onVisibility = () => {
    if (document.visibilityState === 'visible' && stream && !stream.active && root.querySelector('video')) {
      void showLive();
    }
  };
  document.addEventListener('visibilitychange', onVisibility);

  void showLive();
  return root;
}
