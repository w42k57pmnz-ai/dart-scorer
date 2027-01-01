export interface CheckResult {
  name: string;
  ok: boolean;
  detail: string;
}

async function checkCamera(): Promise<CheckResult> {
  const name = 'Kamera';
  if (!navigator.mediaDevices?.getUserMedia) {
    return { name, ok: false, detail: 'nicht verfügbar (HTTPS nötig)' };
  }
  let stream: MediaStream | undefined;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: 'environment', width: { ideal: 3840 }, height: { ideal: 2160 } },
    });
    const { width, height, frameRate } = stream.getVideoTracks()[0].getSettings();
    return { name, ok: true, detail: `${width} × ${height}, ${Math.round(frameRate ?? 0)} Bilder/s` };
  } catch (error) {
    const denied = error instanceof DOMException && error.name === 'NotAllowedError';
    return { name, ok: false, detail: denied ? 'Zugriff nicht erlaubt' : 'keine Kamera gefunden' };
  } finally {
    stream?.getTracks().forEach((track) => track.stop());
  }
}

interface GpuNavigator {
  gpu?: { requestAdapter(): Promise<object | null> };
}

async function checkWebGpu(): Promise<CheckResult> {
  const name = 'KI-Beschleunigung (WebGPU)';
  const adapter = await (navigator as GpuNavigator).gpu?.requestAdapter().catch(() => null);
  return { name, ok: !!adapter, detail: adapter ? 'verfügbar' : 'nicht verfügbar' };
}

export async function checkDevice(): Promise<CheckResult[]> {
  // Kamera zuerst: iOS verlangt dafür einen frischen Fingertipp.
  return [await checkCamera(), await checkWebGpu()];
}
