/** Öffnet die Rückkamera in der höchsten sinnvollen Auflösung. */
export function openCamera(): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    return Promise.reject(new DOMException('Kamera nicht verfügbar', 'NotSupportedError'));
  }
  return navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: 'environment', width: { ideal: 3840 }, height: { ideal: 2160 } },
  });
}

export const closeCamera = (stream: MediaStream | null | undefined): void =>
  stream?.getTracks().forEach((track) => track.stop());

export function cameraErrorText(error: unknown): string {
  switch (error instanceof DOMException ? error.name : '') {
    case 'NotAllowedError':
      return 'Zugriff nicht erlaubt';
    case 'NotSupportedError':
      return 'nicht verfügbar (HTTPS nötig)';
    case 'NotFoundError':
      return 'keine Kamera gefunden';
    default:
      return 'Kamera lässt sich nicht öffnen';
  }
}
