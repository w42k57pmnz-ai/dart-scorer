import { expect, it } from 'vitest';
import { createZip } from '../src/core/zip';

it('schreibt Prüfsumme, Größe und Inhalt korrekt', async () => {
  const zip = await createZip([
    { name: 'a.txt', data: new Blob(['123456789']) },
    { name: 'bilder/ü.txt', data: new Blob(['zwei']) },
  ]);
  const view = new DataView(await zip.arrayBuffer());
  // 0xCBF43926 ist der bekannte CRC-32-Prüfwert für "123456789".
  expect(view.getUint32(14, true)).toBe(0xcbf43926);
  expect(view.getUint32(22, true)).toBe(9);
  expect(view.getUint16(view.byteLength - 12, true)).toBe(2);
  expect(await zip.slice(35, 44).text()).toBe('123456789');
});
