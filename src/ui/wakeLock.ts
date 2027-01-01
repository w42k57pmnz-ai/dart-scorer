let lock: WakeLockSentinel | null = null;
let wanted = false;

async function request(): Promise<void> {
  if (!wanted || lock || document.visibilityState !== 'visible') return;
  try {
    const next = await navigator.wakeLock?.request('screen');
    if (!next) return;
    if (!wanted) return void next.release();
    lock = next;
    next.addEventListener('release', () => (lock = null));
  } catch {
    // Nicht kritisch: z. B. im Stromsparmodus lehnt das System ab.
  }
}

// Das System gibt die Sperre frei, sobald die App in den Hintergrund geht.
document.addEventListener('visibilitychange', () => void request());

/** Hält den Bildschirm während des Spiels an. */
export function keepAwake(on: boolean): void {
  wanted = on;
  if (on) void request();
  else void lock?.release();
}
