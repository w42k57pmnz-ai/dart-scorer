import type { Point } from './core/homography';

/** Ein Trainingsbild mit allem, was die KI daraus lernen soll. Koordinaten in Bildpixeln. */
export interface TrainingImage {
  id: string;
  createdAt: string;
  blob: Blob;
  width: number;
  height: number;
  /** Ankerpunkte der Scheibe, Reihenfolge wie ANCHORS. */
  anchors: Point[];
  darts: (Point & { label: string })[];
  exported: boolean;
}

/** Feste Obergrenze, damit die Bilder nie das Gerät füllen. */
export const MAX_BYTES = 300 * 1024 * 1024;

const STORE = 'images';
let connection: Promise<IDBDatabase> | null = null;

function done<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function open(): Promise<IDBDatabase> {
  if (!connection) {
    const request = indexedDB.open('dart-scorer-images', 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
    connection = done(request);
    connection.then(
      // iOS schließt Verbindungen manchmal im Hintergrund; dann beim nächsten Zugriff neu öffnen.
      (db) => (db.onclose = () => (connection = null)),
      () => (connection = null),
    );
  }
  return connection;
}

async function write(action: (store: IDBObjectStore) => void): Promise<void> {
  const transaction = (await open()).transaction(STORE, 'readwrite');
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
    action(transaction.objectStore(STORE));
  });
}

export async function allImages(): Promise<TrainingImage[]> {
  return done<TrainingImage[]>((await open()).transaction(STORE).objectStore(STORE).getAll());
}

export const totalBytes = (images: TrainingImage[]): number =>
  images.reduce((sum, image) => sum + image.blob.size, 0);

/** Speichert ein Bild. Liefert false, wenn die Obergrenze erreicht ist. */
export async function addImage(image: TrainingImage): Promise<boolean> {
  if (totalBytes(await allImages()) + image.blob.size > MAX_BYTES) return false;
  await write((store) => store.put(image));
  // Bittet das System, die Bilder bei Platzmangel nicht einfach zu löschen.
  void navigator.storage?.persist?.().catch(() => false);
  return true;
}

export const markExported = (images: TrainingImage[]): Promise<void> =>
  write((store) => images.forEach((image) => store.put({ ...image, exported: true })));

export const deleteImages = (images: TrainingImage[]): Promise<void> =>
  write((store) => images.forEach(({ id }) => store.delete(id)));

export const formatMegabytes = (bytes: number): string =>
  `${(bytes / 1024 / 1024).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB`;
