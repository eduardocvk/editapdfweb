import * as pdfjs from './vendor/pdf.mjs';
import * as pdfLib from './vendor/pdf-lib.mjs';
import { createPdfOperations } from './pdf-operations.mjs';

const vendor = new URL('./vendor/', import.meta.url);
pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.mjs', vendor).href;
const operations = createPdfOperations(pdfLib);
const get = id => document.getElementById(id);
const pages = [];
let selected = 0;
let busy = false;
let renderSequence = 0;

async function loadSource(file) {
  if (file.size > 100 * 1024 * 1024) throw new Error('El archivo supera 100 MB.');
  const extension = file.name.split('.').at(-1).toLowerCase();
  if (!['pdf', 'jpg', 'jpeg', 'png'].includes(extension)) throw new Error('Formato no compatible.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const source = extension === 'pdf' ? await operations.loadPdf(bytes) : await operations.imagePdf(bytes, extension);
  source.name = file.name;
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
  get('empty').hidden = pages.length > 0;
  get('workspace').hidden = pages.length === 0;
  get('open').disabled = get('choose').disabled = busy;
  get('save').disabled = busy || !pages.length;
  get('count').textContent = `Páginas (${pages.length})`;
  get('up').disabled = busy || selected === 0;
  get('down').disabled = busy || selected >= pages.length - 1;
  for (const id of ['rotate', 'duplicate', 'remove']) get(id).disabled = busy;
  const items = pages.map((page, index) => {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.disabled = busy;
    button.textContent = `${index + 1}. ${page.source.name} · ${page.index + 1}`;
    button.setAttribute('aria-current', String(index === selected));
    button.onclick = () => { selected = index; refresh(); get('list').children[index].firstChild.focus(); };
    item.append(button);
    return item;
  });
  get('list').replaceChildren(...items);
  if (pages.length && !busy) void showPage(pages[selected]);
}

async function showPage(entry) {
  const sequence = ++renderSequence;
  const canvas = get('canvas');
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
    canvas.width = buffer.width;
    canvas.height = buffer.height;
    canvas.getContext('2d').drawImage(buffer, 0, 0);
    canvas.hidden = false;
  } catch (error) {
    if (sequence === renderSequence) get('status').textContent = `No se pudo mostrar la página: ${error.message}`;
  }
}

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
