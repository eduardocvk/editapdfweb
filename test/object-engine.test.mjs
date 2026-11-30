import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { init } from '@embedpdf/pdfium';
import { PDFDocument } from 'pdf-lib';
import { createObjectEngine } from '../web/object-engine.mjs';

test('edits real text, adds and transforms a bitmap, then deletes it', async () => {
  const engine = createObjectEngine(await init({
    wasmBinary: await readFile(new URL(import.meta.resolve('@embedpdf/pdfium/pdfium.wasm')))
  }));
  const doc = await PDFDocument.create();
  doc.addPage([300, 400]).drawText('Texto original', { x: 30, y: 250 });
  const original = await doc.save();
  const [text] = engine.inspect(original, 0);
  const edited = engine.edit(original, 0, { action: 'text', item: text, text: 'Texto nuevo 123' });
  assert.equal(edited.items[0].text, 'Texto nuevo 123');
  assert.equal(engine.inspect(original, 0)[0].text, 'Texto original');
  const pixels = new Uint8Array([20, 60, 200, 255, 35, 80, 240, 255]);
  const withImage = engine.edit(edited.bytes, 0, {
    action: 'addImage', image: { width: 2, height: 1, bgra: pixels },
    x: 10, y: 20, width: 120, height: 60
  });
  const image = withImage.items.find(object => object.type === 3);
  assert.equal(image.width, 120);
  assert.equal(image.height, 60);
  const moved = engine.edit(withImage.bytes, 0, { action: 'position', item: image,
    x: 30, y: 40, width: 80, height: 40 });
  const transformed = moved.items.find(object => object.type === 3);
  assert.deepEqual([transformed.x, transformed.y, transformed.width, transformed.height], [30, 40, 80, 40]);
  const replaced = engine.edit(moved.bytes, 0, { action: 'image', item: transformed,
    image: { width: 1, height: 1, bgra: pixels.subarray(0, 4) } });
  assert.equal(replaced.items.find(object => object.type === 3).width, 80);
  const deleted = engine.edit(replaced.bytes, 0, { action: 'remove', item: transformed });
  assert.equal(deleted.items.length, 1);
  assert.equal(deleted.items[0].text, 'Texto nuevo 123');
  assert.equal((await PDFDocument.load(deleted.bytes)).getPageCount(), 1);
});
