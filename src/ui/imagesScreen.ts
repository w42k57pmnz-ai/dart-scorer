import { ANCHORS } from '../core/calibration';
import { createZip } from '../core/zip';
import {
  allImages,
  deleteImages,
  formatMegabytes,
  markExported,
  MAX_BYTES,
  totalBytes,
  type TrainingImage,
} from '../imageStore';
import { h } from './dom';

/** Kleine Pakete, damit das iPhone sie sicher verarbeiten kann. */
const PACKAGE_SIZE = 100;

async function buildPackage(images: TrainingImage[]): Promise<File> {
  const labels = {
    version: 1,
    anchors: ANCHORS.map((a) => a.name),
    images: images.map(({ blob: _blob, exported: _exported, ...rest }) => ({ ...rest, file: `images/${rest.id}.jpg` })),
  };
  const zip = await createZip([
    { name: 'labels.json', data: new Blob([JSON.stringify(labels)]) },
    ...images.map(({ id, blob }) => ({ name: `images/${id}.jpg`, data: blob })),
  ]);
  return new File([zip], `dart-bilder-${images[0].id.slice(0, 14)}.zip`, { type: 'application/zip' });
}

/** Öffnet das Teilen-Menü, sonst einen normalen Download. Liefert false bei Abbruch. */
async function handOver(file: File): Promise<boolean> {
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return true;
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return false;
    }
  }
  const url = URL.createObjectURL(file);
  h('a', { href: url, download: file.name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return true;
}

interface ImagesOptions {
  onCapture(): void;
  onBack(): void;
}

export function imagesScreen({ onCapture, onBack }: ImagesOptions): HTMLElement {
  const back = h('button', { type: 'button', className: 'secondary' }, 'Zurück');
  back.addEventListener('click', onBack);
  const capture = h('button', { type: 'button' }, 'Bilder aufnehmen');
  capture.addEventListener('click', onCapture);
  const content = h('div', { className: 'stack' });
  const error = h('p', { className: 'error', role: 'alert' });

  const button = (label: string, action: (self: HTMLButtonElement) => Promise<void>) => {
    const node = h('button', { type: 'button', className: 'secondary' }, label);
    node.addEventListener('click', async () => {
      node.disabled = true;
      error.textContent = '';
      try {
        await action(node);
      } catch {
        error.textContent = 'Das hat nicht geklappt. Versuch es noch einmal.';
      } finally {
        node.disabled = false;
      }
    });
    return node;
  };

  async function refresh(): Promise<void> {
    const images = await allImages();
    const bytes = totalBytes(images);
    const open = images.filter((image) => !image.exported).slice(0, PACKAGE_SIZE);
    const exported = images.filter((image) => image.exported);
    const remove = (label: string, which: TrainingImage[], question: string) =>
      which.length > 0 &&
      button(label, async () => {
        if (!confirm(question)) return;
        await deleteImages(which);
        await refresh();
      });

    content.replaceChildren(
      h(
        'p',
        {},
        h('strong', {}, `${images.length} ${images.length === 1 ? 'Bild' : 'Bilder'}`),
        ` · ${formatMegabytes(bytes)} von höchstens ${formatMegabytes(MAX_BYTES)}`,
      ),
      h('progress', { max: MAX_BYTES, value: bytes, ariaLabel: 'Belegter Bildspeicher' }),
      ...[
        open.length > 0 &&
          button(`Neue Bilder als Paket vorbereiten (${open.length})`, async (self) => {
            self.textContent = 'Paket wird gepackt …';
            const file = await buildPackage(open);
            // Eigener Knopf, weil iOS das Teilen-Menü nur direkt nach einem Fingertipp öffnet.
            self.replaceWith(
              button(`Paket sichern (${formatMegabytes(file.size)})`, async () => {
                if (!(await handOver(file))) return;
                await markExported(open);
                await refresh();
              }),
            );
          }),
        remove(
          `Übertragene Bilder löschen (${exported.length})`,
          exported,
          `Übertragene Bilder (${exported.length}) vom iPhone löschen? Prüfe vorher, ob das Paket auf dem PC angekommen ist.`,
        ),
        remove(
          'Alle Bilder löschen',
          images,
          `Wirklich alle Bilder (${images.length}) löschen? Das lässt sich nicht rückgängig machen.`,
        ),
      ].filter((node) => node !== false),
    );
  }

  refresh().catch(() => (error.textContent = 'Die Bilder lassen sich gerade nicht laden.'));

  return h(
    'main',
    { className: 'page' },
    h('header', { className: 'bar' }, h('h1', {}, 'Trainingsbilder'), back),
    h(
      'p',
      {},
      'Aus diesen Bildern lernt die KI deine Scheibe kennen. Sie bleiben auf diesem iPhone, bis du sie selbst überträgst.',
    ),
    capture,
    content,
    error,
  );
}
