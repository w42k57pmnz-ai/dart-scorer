import { cameraErrorText, closeCamera, openCamera } from './camera';

export interface CheckResult {
  name: string;
  ok: boolean;
  detail: string;
}

async function checkCamera(): Promise<CheckResult> {
  const name = 'Kamera';
  let stream: MediaStream | undefined;
  try {
    stream = await openCamera();
    const { width, height, frameRate } = stream.getVideoTracks()[0].getSettings();
    return { name, ok: true, detail: `${width} × ${height}, ${Math.round(frameRate ?? 0)} Bilder/s` };
  } catch (error) {
    return { name, ok: false, detail: cameraErrorText(error) };
  } finally {
    closeCamera(stream);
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
