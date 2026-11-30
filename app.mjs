import * as pdfjs from './vendor/pdf.mjs';
import * as pdfLib from './vendor/pdf-lib.mjs';
import { createPdfOperations } from './pdf-operations.mjs';
import { createObjectEngine } from './object-engine.mjs';
import { groupTextLines } from './text-lines.mjs';
import { createFormEditor } from './form-fields.mjs';

const vendor = new URL('./vendor/', import.meta.url);
pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.mjs', vendor).href;
const operations = createPdfOperations(pdfLib);
const forms = createFormEditor(pdfLib);
const get = id => document.getElementById(id);
const pages = [];
let selected = 0;
let busy = false;
let renderSequence = 0;
let editing = false;
let objectSequence = 0;
let objectKey = null;
let objects = [];
let engine;
let frame;
let imageAction = 'addImage';
let placingText = false;
let inlineDraft;
let drag;

function getEngine() {
  engine ??= (async () => {
    const { init } = await import('./vendor/pdfium.mjs');
    const response = await fetch(new URL('pdfium.wasm', vendor));
    if (!response.ok) throw new Error('No se pudo cargar el motor de edición.');
    return createObjectEngine(await init({ wasmBinary: await response.arrayBuffer() }));
  })().catch(error => { engine = undefined; throw error; });
  return engine;
}

async function loadSource(file) {
  if (file.size > 100 * 1024 * 1024) throw new Error('El archivo supera 100 MB.');
  const extension = file.name.split('.').at(-1).toLowerCase();
  if (!['pdf', 'jpg', 'jpeg', 'png'].includes(extension)) throw new Error('Formato no compatible.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const source = extension === 'pdf' ? await operations.loadPdf(bytes) : await operations.imagePdf(bytes, extension);
  source.name = file.name;
  return openPreview(source);
}

async function openPreview(source) {
  source.preview = pdfjs.getDocument({
    data: source.bytes.slice(), isEvalSupported: false, enableXfa: false,
    cMapUrl: new URL('cmaps/', vendor).href, cMapPacked: true,
    standardFontDataUrl: new URL('standard_fonts/', vendor).href,
    wasmUrl: new URL('wasm/', vendor).href,
    iccUrl: new URL('iccs/', vendor).href
  });
  try { await source.preview.promise; }
  catch (error) { await source.preview.destroy(); throw error; }
  return source;
}

async function addFiles(files) {
  if (busy || !files.length) return;
  busy = true;
  refresh();
  get('status').textContent = 'Abriendo archivos…';
  const failures = [];
  for (const file of files) {
    try {
      const source = await loadSource(file);
      for (let index = 0; index < source.document.getPageCount(); index++) {
        pages.push({ source, index, rotation: 0 });
      }
    } catch (error) { failures.push(`${file.name}: ${error.message}`); }
  }
  busy = false;
  get('status').textContent = failures.join(' · ');
  refresh();
}

function refresh() {
  if (inlineDraft?.entry !== pages[selected]) closeInline(false);
  get('empty').hidden = pages.length > 0;
  get('workspace').hidden = pages.length === 0;
  get('open').disabled = get('choose').disabled = busy;
  get('save').disabled = busy || !pages.length;
  get('count').textContent = `Páginas (${pages.length})`;
  get('up').disabled = busy || selected === 0;
  get('down').disabled = busy || selected >= pages.length - 1;
  get('edit').disabled = busy;
  get('edit').setAttribute('aria-pressed', String(editing));
  get('workspace').classList.toggle('editing', editing);
  get('workspace').classList.toggle('placing', placingText);
  for (const id of ['place-text', 'add-image']) {
    get(id).hidden = !editing;
    get(id).disabled = true;
  }
  get('place-text').setAttribute('aria-pressed', String(placingText));
  get('inline-editor').inert = busy;
  get('object-editor').hidden = !editing;
  get('object-controls').disabled = true;
  for (const id of ['rotate', 'duplicate', 'remove']) get(id).disabled = busy;
  const items = pages.map((page, index) => {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.disabled = busy;
    button.textContent = `${index + 1}. ${page.source.name} · ${page.index + 1}`;
    button.setAttribute('aria-current', String(index === selected));
    button.onclick = () => { selected = index; objectKey = null; refresh(); get('list').children[index].firstChild.focus(); };
    item.append(button);
    return item;
  });
  get('list').replaceChildren(...items);
  if (pages.length && !busy) void showPage(pages[selected]);
  if (pages.length && editing && !busy) void showObjects(pages[selected]);
}

async function showPage(entry) {
  const sequence = ++renderSequence;
  const canvas = get('canvas');
  frame = undefined;
  canvas.hidden = true;
  try {
    const document = await entry.source.preview.promise;
    const page = await document.getPage(entry.index + 1);
    if (sequence !== renderSequence) return;
    const rotation = (page.rotate + entry.rotation) % 360;
    const size = page.getViewport({ scale: 1, rotation });
    const viewport = page.getViewport({ scale: Math.min(1.5, 1000 / Math.max(size.width, size.height)), rotation });
    const buffer = window.document.createElement('canvas');
    buffer.width = Math.ceil(viewport.width);
    buffer.height = Math.ceil(viewport.height);
    await page.render({ canvas: buffer, canvasContext: buffer.getContext('2d'), viewport }).promise;
    if (sequence !== renderSequence) return;
    frame = { buffer, viewport, entry };
    drawFrame();
    canvas.hidden = false;
  } catch (error) {
    if (sequence === renderSequence) get('status').textContent = `No se pudo mostrar la página: ${error.message}`;
  }
}

function drawFrame() {
  if (!frame || frame.entry !== pages[selected]) return;
  const { buffer, viewport } = frame;
  const canvas = get('canvas');
  canvas.width = buffer.width;
  canvas.height = buffer.height;
  const context = canvas.getContext('2d');
  context.drawImage(buffer, 0, 0);
  const object = editing && selectedObject();
  if (object) {
    const dx = drag?.dx ?? 0;
    const dy = drag?.dy ?? 0;
    const [left, top] = viewport.convertToViewportPoint(object.x + dx, object.y + dy);
    const width = drag?.width ?? object.width;
    const height = drag?.height ?? object.height;
    const [right, bottom] = viewport.convertToViewportPoint(object.x + width + dx, object.y + height + dy);
    context.strokeStyle = '#234ec9';
    context.lineWidth = 2;
    context.strokeRect(left, top, right - left, bottom - top);
    if (object.type === 3) {
      context.fillStyle = '#234ec9';
      context.fillRect(right - 5, bottom - 5, 10, 10);
    }
  }
  positionInline();
}

function selectedObject() {
  return objects.find(object => object.key === objectKey);
}

async function showObjects(entry) {
  const sequence = ++objectSequence;
  try {
    const editor = await getEngine();
    if (sequence !== objectSequence || entry !== pages[selected] || busy || !editing) return;
    const pageObjects = groupTextLines(editor.inspect(entry.source.bytes, entry.index));
    objects = [...pageObjects, ...forms.fields(entry.source.document, entry.index)];
    const choices = objects.map(object => new Option(object.type === 3 ? `Imagen ${object.key + 1}`
      : object.form ? `${object.type === 7 ? (object.checked ? '☑' : '☐') : 'Campo'} · ${object.name}`
      : (object.text || 'Texto sin mapa Unicode').slice(0, 105), object.key));
    get('object-list').replaceChildren(new Option('Selecciona un objeto', ''), ...choices);
    const grouped = objects.find(object => object.members?.includes(objectKey));
    if (grouped) objectKey = grouped.key;
    if (!selectedObject()) objectKey = null;
    get('object-controls').disabled = false;
    get('place-text').disabled = get('add-image').disabled = false;
    updateObjectControls();
  } catch (error) {
    if (sequence === objectSequence && editing) get('status').textContent = error.message;
  }
}

function updateObjectControls() {
  const object = selectedObject();
  const image = object?.type === 3;
  get('object-list').value = object?.key ?? '';
  get('text-fields').hidden = object?.type !== 1;
  get('position-fields').hidden = !object || !!object.form;
  get('toggle-checkbox').hidden = object?.type !== 7;
  get('toggle-checkbox').textContent = object?.checked ? 'Desmarcar casilla' : 'Marcar casilla';
  get('object-text').value = object?.text ?? '';
  get('object-text').readOnly = !object?.textEditable;
  get('apply-text').disabled = !object?.textEditable;
  get('text-unavailable').hidden = !!object?.textEditable;
  get('replace-image').hidden = !image;
  get('width-label').hidden = get('height-label').hidden = !image;
  get('apply-position').textContent = image ? 'Aplicar posición y tamaño' : 'Aplicar posición';
  for (const [id, key] of [['object-x','x'], ['object-y','y'], ['object-w','width'], ['object-h','height']]) {
    get(id).value = object ? Math.round(object[key] * 10) / 10 : '';
  }
  drawFrame();
}

async function applyObjectChange(createChange) {
  if (busy || !editing || !pages.length) return false;
  const entry = pages[selected];
  const oldSource = entry.source;
  const item = selectedObject();
  busy = true;
  refresh();
  try {
    const editor = await getEngine();
    const geometry = oldSource.document.getPage(entry.index).getSize();
    const change = await createChange(item, geometry);
    const result = change.action === 'form'
      ? await forms.update(oldSource.bytes, entry.index, change.item, change.text)
      : editor.edit(oldSource.bytes, entry.index, change);
    const source = await operations.loadPdf(result.bytes);
    if (source.document.getPageCount() !== oldSource.document.getPageCount()) throw new Error('La copia perdió páginas.');
    source.name = oldSource.name;
    await openPreview(source);
    const duplicated = pages.filter(page => page.source === oldSource && page.index === entry.index).length > 1;
    for (const page of pages) if (page.source === oldSource && (!duplicated || page === entry)) page.source = source;
    if (!pages.some(page => page.source === oldSource)) await oldSource.preview.destroy();
    objectKey = change.action === 'remove' ? null : result.changedKey ?? objectKey;
    get('status').textContent = result.substitutedFont
      ? (change.item?.members ? 'Línea unificada con Helvetica. Descarga el PDF para guardarla.'
        : 'Texto aplicado con Helvetica porque la fuente original no admite todos los caracteres.')
      : 'Cambio aplicado. Descarga el PDF para guardarlo.';
    return true;
  } catch (error) {
    get('status').textContent = error.message;
    return false;
  }
  finally { busy = false; refresh(); }
}

async function imagePixels(file) {
  if (file.size > 30 * 1024 * 1024 || !/\.(jpe?g|png)$/i.test(file.name)) throw new Error('Elige un JPG o PNG de hasta 30 MB.');
  const bitmap = await createImageBitmap(file);
  try {
    const { width, height } = bitmap;
    if (width * height > 25_000_000) throw new Error('La imagen supera 25 megapíxeles.');
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    context.drawImage(bitmap, 0, 0);
    const bgra = context.getImageData(0, 0, width, height).data;
    for (let index = 0; index < bgra.length; index += 4) {
      const red = bgra[index];
      bgra[index] = bgra[index + 2];
      bgra[index + 2] = red;
    }
    return { width, height, bgra };
  } finally { bitmap.close(); }
}

get('edit').onclick = () => {
  editing = !editing;
  placingText = false;
  closeInline(false);
  objectKey = null;
  objects = [];
  get('status').textContent = editing ? 'Doble clic para editar texto. Arrastra un objeto para moverlo.' : '';
  refresh();
};
get('object-list').onchange = event => {
  closeInline(false);
  const key = event.target.value;
  objectKey = !key ? null : key.startsWith('field:') ? key : Number(key);
  updateObjectControls();
};
function pagePoint(event) {
  const area = get('canvas').getBoundingClientRect();
  const { viewport, buffer } = frame;
  return viewport.convertToPdfPoint((event.clientX - area.left) * buffer.width / area.width,
    (event.clientY - area.top) * buffer.height / area.height);
}

function hitObject(x, y) {
  return objects.findLast(object => x >= object.x && x <= object.x + object.width &&
    y >= object.y && y <= object.y + object.height);
}

function positionInline() {
  if (!inlineDraft || !frame || frame.entry !== inlineDraft.entry) return;
  const area = get('canvas').getBoundingClientRect();
  const { viewport, buffer } = frame;
  const [x, y] = viewport.convertToViewportPoint(inlineDraft.x, inlineDraft.top);
  const projectedWidth = Math.abs((inlineDraft.item?.width ?? 0) * viewport.scale * area.width / buffer.width);
  const width = Math.min(Math.max(320, projectedWidth + 72), area.width);
  const editor = get('inline-editor');
  const input = get('inline-text');
  editor.style.width = `${width}px`;
  input.style.height = 'auto';
  input.style.height = `${Math.min(145, Math.max(32, input.scrollHeight + 2))}px`;
  editor.style.left = `${Math.max(0, Math.min(area.width - width, x * area.width / buffer.width))}px`;
  editor.style.top = `${Math.max(0, Math.min(area.height - editor.offsetHeight, y * area.height / buffer.height))}px`;
}

function openInline(item, x, y) {
  if (item && !item.textEditable) {
    get('status').textContent = 'Este texto usa un modo de dibujo especial.';
    return;
  }
  inlineDraft = { entry: pages[selected], item, x: item?.x ?? x, y: item?.y ?? y - 14, top: item ? item.y + item.height : y };
  get('inline-editor').hidden = false;
  const input = get('inline-text');
  input.value = item?.text ?? '';
  positionInline();
  input.focus();
  if (item) input.select();
}

function closeInline(focus = true) {
  if (!inlineDraft) return;
  inlineDraft = undefined;
  get('inline-editor').hidden = true;
  if (focus) get('canvas').focus({ preventScroll: true });
}

get('place-text').onclick = () => {
  closeInline(false);
  placingText = !placingText;
  get('place-text').setAttribute('aria-pressed', String(placingText));
  get('workspace').classList.toggle('placing', placingText);
  get('status').textContent = placingText ? 'Pulsa en la página donde quieras escribir.' : '';
};
get('inline-editor').onsubmit = async event => {
  event.preventDefault();
  const draft = inlineDraft;
  if (!draft || busy) return;
  const text = get('inline-text').value;
  if (draft.item && text === draft.item.text) { closeInline(); return; }
  const success = await applyObjectChange(() => draft.item
    ? { action: draft.item.form ? 'form' : 'text', item: draft.item, text }
    : { action: 'addText', text, size: 14, x: draft.x, y: draft.y });
  if (success) closeInline();
  else if (inlineDraft === draft) get('inline-text').focus();
};
get('cancel-inline').onclick = () => closeInline();
get('inline-text').oninput = positionInline;
get('inline-editor').onkeydown = event => {
  if (event.key === 'Escape' && !busy) { event.preventDefault(); closeInline(); }
  if (event.key === 'Enter' && event.target === get('inline-text') &&
      !(event.shiftKey && inlineDraft?.item?.multiline)) {
    event.preventDefault();
    if (!event.isComposing) get('inline-editor').requestSubmit();
  }
};

const surface = get('canvas');
surface.onpointerdown = event => {
  if (!editing || !frame || inlineDraft || event.button !== 0 || get('object-controls').disabled) return;
  const [x, y] = pagePoint(event);
  if (placingText) {
    placingText = false;
    get('workspace').classList.remove('placing');
    get('place-text').setAttribute('aria-pressed', 'false');
    openInline(null, x, y);
    event.preventDefault();
    return;
  }
  const previous = selectedObject();
  const tolerance = 8 * frame.buffer.width / get('canvas').getBoundingClientRect().width / frame.viewport.scale;
  const resizing = previous?.type === 3 && Math.abs(previous.x + previous.width - x) <= tolerance &&
    Math.abs(previous.y + previous.height - y) <= tolerance;
  const item = resizing ? previous : hitObject(x, y);
  objectKey = item?.key ?? null;
  updateObjectControls();
  if (item && !item.form) {
    drag = { item, x, y, resizing, clientX: event.clientX, clientY: event.clientY, pointer: event.pointerId };
    surface.setPointerCapture(event.pointerId);
  }
};
surface.onpointermove = event => {
  if (!drag || drag.pointer !== event.pointerId || !frame) return;
  if (!drag.moving && Math.hypot(event.clientX - drag.clientX, event.clientY - drag.clientY) < 4) return;
  const [x, y] = pagePoint(event);
  drag.moving = true;
  if (drag.resizing) {
    const scale = Math.max(.02, (x - drag.item.x) / drag.item.width);
    drag.width = drag.item.width * scale;
    drag.height = drag.item.height * scale;
  } else {
    drag.dx = x - drag.x;
    drag.dy = y - drag.y;
  }
  drawFrame();
};
surface.onpointerup = event => {
  if (!drag || drag.pointer !== event.pointerId) return;
  const { item, moving, dx = 0, dy = 0, width = item.width, height = item.height } = drag;
  drag = undefined;
  if (!moving) return;
  void applyObjectChange(() => ({ action: 'position', item, x: item.x + dx, y: item.y + dy,
    width, height }));
};
surface.onlostpointercapture = () => {
  if (drag) { drag = undefined; drawFrame(); }
};
surface.ondblclick = event => {
  if (!editing || !frame || inlineDraft || get('object-controls').disabled) return;
  const item = hitObject(...pagePoint(event));
  if (item?.type === 1) openInline(item);
  if (item?.type === 7) toggleCheckbox(item);
};
surface.onkeydown = event => {
  const item = selectedObject();
  if (!editing || busy || !item) return;
  if (event.key === 'Enter' && item.type === 1) { event.preventDefault(); openInline(item); }
  if (event.key === 'Enter' && item.type === 7) { event.preventDefault(); toggleCheckbox(item); }
  if (event.key === 'Delete' && !item.form) {
    event.preventDefault();
    void applyObjectChange(() => ({ action: 'remove', item }));
  }
};
window.addEventListener('resize', positionInline);
get('apply-text').onclick = () => void applyObjectChange(item => ({ item, action: item.form ? 'form' : 'text', text: get('object-text').value }));
function toggleCheckbox(item) {
  void applyObjectChange(() => ({ item, action: 'form', text: !item.checked }));
}
get('toggle-checkbox').onclick = () => toggleCheckbox(selectedObject());
get('apply-position').onclick = () => void applyObjectChange(item => ({
  item, action: 'position', x: get('object-x').valueAsNumber, y: get('object-y').valueAsNumber,
  width: get('object-w').valueAsNumber, height: get('object-h').valueAsNumber
}));
get('delete-object').onclick = () => void applyObjectChange(item => ({ item, action: 'remove' }));
get('add-image').onclick = () => { imageAction = 'addImage'; get('object-file').click(); };
get('replace-image').onclick = () => { imageAction = 'image'; get('object-file').click(); };
get('object-file').onchange = event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  const action = imageAction;
  void applyObjectChange(async (item, geometry) => {
    const image = await imagePixels(file);
    const scale = Math.min(geometry.width * .5 / image.width, geometry.height * .5 / image.height);
    const width = image.width * scale, height = image.height * scale;
    return { item, action, image, width, height, x: (geometry.width - width) / 2, y: (geometry.height - height) / 2 };
  });
};

function move(offset) {
  const current = pages[selected];
  pages.splice(selected, 1);
  selected += offset;
  pages.splice(selected, 0, current);
  refresh();
}
get('up').onclick = () => move(-1);
get('down').onclick = () => move(1);
get('rotate').onclick = () => { pages[selected].rotation = (pages[selected].rotation + 90) % 360; refresh(); };
get('duplicate').onclick = () => { pages.splice(selected + 1, 0, { ...pages[selected] }); selected++; refresh(); };
get('remove').onclick = () => {
  objectKey = null;
  const [{ source }] = pages.splice(selected, 1);
  if (!pages.some(page => page.source === source)) {
    ++renderSequence;
    void source.preview.destroy();
  }
  selected = Math.max(0, Math.min(selected, pages.length - 1));
  refresh();
};
get('open').onclick = get('choose').onclick = () => get('files').click();
get('files').onchange = event => {
  const files = Array.from(event.target.files);
  event.target.value = '';
  void addFiles(files);
};
get('save').onclick = async () => {
  busy = true;
  refresh();
  get('status').textContent = 'Preparando el PDF…';
  try {
    const bytes = await operations.save(pages);
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = pages[0].source.name.replace(/\.[^.]+$/, '') + '_editado.pdf';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
    get('status').textContent = 'PDF listo para descargar.';
  } catch (error) { get('status').textContent = error.message; }
  finally { busy = false; refresh(); }
};
document.addEventListener('dragover', event => {
  if (!event.dataTransfer.types.includes('Files')) return;
  event.preventDefault();
  document.body.classList.add('dragging');
});
document.addEventListener('dragleave', event => {
  if (!event.relatedTarget) document.body.classList.remove('dragging');
});
document.addEventListener('drop', event => {
  event.preventDefault();
  document.body.classList.remove('dragging');
  void addFiles(Array.from(event.dataTransfer.files));
});
