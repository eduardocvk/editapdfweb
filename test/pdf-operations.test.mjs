import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument, PDFName, degrees } from 'pdf-lib';
import { createPdfOperations } from '../web/pdf-operations.mjs';

const pdf = createPdfOperations({ PDFDocument, PDFName, degrees });

test('combines, reorders, rotates and duplicates pages in the exported PDF', async () => {
  const a = await PDFDocument.create();
  a.addPage([200, 300]).drawText('Primera');
  a.addPage([300, 400]).drawText('Segunda');
  const b = await PDFDocument.create();
  b.addPage([400, 500]);
  const first = await pdf.loadPdf(await a.save());
  const second = await pdf.loadPdf(await b.save());
  const output = await pdf.save([
    { source: second, index: 0, rotation: 90 },
    { source: first, index: 1, rotation: 0 },
    { source: first, index: 1, rotation: 0 }
  ]);
  const saved = await PDFDocument.load(output);
  assert.deepEqual(saved.getPages().map(page => [page.getWidth(), page.getRotation().angle]),
    [[400, 90], [300, 0], [300, 0]]);
});

test('keeps the original bytes of a form and rejects a lossy rewrite', async () => {
  const document = await PDFDocument.create();
  const page = document.addPage();
  document.getForm().createTextField('name').addToPage(page);
  const bytes = await document.save();
  const source = await pdf.loadPdf(bytes);
  const entry = { source, index: 0, rotation: 0 };
  assert.deepEqual(await pdf.save([entry]), bytes);
  await assert.rejects(pdf.save([{ ...entry, rotation: 90 }]), /formularios/);
});
