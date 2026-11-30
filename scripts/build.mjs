import { cp, mkdir } from 'node:fs/promises';

await mkdir('dist/vendor', { recursive: true });
await cp('web', 'dist', { recursive: true });
await cp('node_modules/pdf-lib/dist/pdf-lib.esm.min.js', 'dist/vendor/pdf-lib.mjs');
await cp('node_modules/pdf-lib/LICENSE.md', 'dist/vendor/pdf-lib-LICENSE.md');
const pdfjs = 'node_modules/pdfjs-dist';
for (const file of ['pdf.mjs', 'pdf.worker.mjs']) {
  await cp(`${pdfjs}/build/${file}`, `dist/vendor/${file}`);
}
for (const path of ['LICENSE', 'cmaps', 'standard_fonts', 'wasm', 'iccs', 'image_decoders']) {
  await cp(`${pdfjs}/${path}`, `dist/vendor/${path}`, { recursive: true });
}
const pdfium = 'node_modules/@embedpdf/pdfium';
await cp(`${pdfium}/dist/index.browser.js`, 'dist/vendor/pdfium.mjs');
await cp(`${pdfium}/dist/pdfium.wasm`, 'dist/vendor/pdfium.wasm');
await cp(`${pdfium}/LICENSE`, 'dist/vendor/embedpdf-LICENSE');
await cp(`${pdfium}/LICENSE.pdfium`, 'dist/vendor/pdfium-LICENSE');
console.log('Web generada en dist/.');
