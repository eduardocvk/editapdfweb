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
console.log('Web generada en dist/.');
