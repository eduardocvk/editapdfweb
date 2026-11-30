import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { init } from '@embedpdf/pdfium';
import * as lib from 'pdf-lib';
import { createObjectEngine } from '../web/object-engine.mjs';
import { createFormEditor } from '../web/form-fields.mjs';
import { groupTextLines } from '../web/text-lines.mjs';

test('joins characters and nearby words while preserving a separate column', async () => {
  const engine = createObjectEngine(await init({
    wasmBinary: await readFile(new URL(import.meta.resolve('@embedpdf/pdfium/pdfium.wasm')))
  }));
  const doc = await lib.PDFDocument.create();
  const font = await doc.embedFont(lib.StandardFonts.Helvetica);
  const page = doc.addPage([300, 400]);
  page.drawText('Columna aparte', { x: 180, y: 300, size: 12 });
  let x = 25;
  for (const character of 'Temporada') {
    page.drawText(character, { x, y: 300, size: 12 });
    x += font.widthOfTextAtSize(character, 12);
  }
  page.drawText('2025', { x: x + 4, y: 300, size: 12 });
  const input = await doc.save();
  const groups = groupTextLines(engine.inspect(input, 0));
  const line = groups.find(item => item.text === 'Temporada 2025');
  assert.ok(line);
  assert.equal(line.members.length, 10);
  const result = engine.edit(input, 0, { action: 'text', item: line, text: 'Temporada 2027' });
  assert.deepEqual(result.items.map(item => item.text.trim()), ['Columna aparte', 'Temporada 2027']);
});

test('changes form values and keeps the widgets and read-only flags', async () => {
  const forms = createFormEditor(lib);
  const doc = await lib.PDFDocument.create();
  const page = doc.addPage([300, 400]);
  const form = doc.getForm();
  const text = form.createTextField('Nombre');
  text.setText('Original');
  text.enableReadOnly();
  text.addToPage(page, { x: 25, y: 200, width: 150, height: 22 });
  const list = form.createOptionList('Temporada');
  list.setOptions(['2025']);
  list.select('2025');
  list.addToPage(page, { x: 25, y: 160, width: 80, height: 20 });
  const check = form.createCheckBox('Renovación');
  check.addToPage(page, { x: 25, y: 120, width: 18, height: 18 });
  const initial = await doc.save();
  const entries = forms.fields(doc, 0);
  assert.equal(entries.length, 3);
  const updated = await forms.update(initial, 0, entries[0], 'Edición');
  const selected = await forms.update(updated.bytes, 0, entries[1], '2027');
  const toggled = await forms.update(selected.bytes, 0, entries[2], true);
  const reopened = await lib.PDFDocument.load(toggled.bytes);
  assert.equal(reopened.getForm().getTextField('Nombre').getText(), 'Edición');
  assert.equal(reopened.getForm().getTextField('Nombre').isReadOnly(), true);
  assert.deepEqual(reopened.getForm().getOptionList('Temporada').getSelected(), ['2027']);
  assert.equal(reopened.getForm().getCheckBox('Renovación').isChecked(), true);
  assert.equal(forms.fields(reopened, 0).length, 3);
});
