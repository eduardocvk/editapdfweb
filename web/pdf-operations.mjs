export function createPdfOperations({ PDFDocument, PDFName, degrees }) {
  return {
    async loadPdf(bytes) {
      const document = await PDFDocument.load(bytes, { updateMetadata: false });
      const protectedStructure = ['AcroForm', 'Outlines', 'StructTreeRoot', 'Names', 'Dests']
        .some(key => document.catalog.has(PDFName.of(key))) ||
        document.getPages().some(page => (page.node.Annots()?.size() ?? 0) > 0);
      return { bytes, document, protectedStructure };
    },
    async imagePdf(bytes, kind) {
      const document = await PDFDocument.create();
      const image = await (kind === 'png' ? document.embedPng(bytes) : document.embedJpg(bytes));
      const dimensions = image.width > image.height ? [841.89, 595.28] : [595.28, 841.89];
      const [width, height] = dimensions;
      const size = image.scaleToFit(width, height);
      document.addPage(dimensions).drawImage(image, {
        x: (width - size.width) / 2, y: (height - size.height) / 2, ...size
      });
      return this.loadPdf(await document.save());
    },
    async save(pages) {
      if (!pages.length) throw new Error('Añade al menos una página.');
      const first = pages[0].source;
      const unchanged = pages.length === first.document.getPageCount() &&
        pages.every((page, index) => page.source === first && page.index === index && !page.rotation);
      if (unchanged) return first.bytes;
      if (pages.some(page => page.source.protectedStructure)) {
        throw new Error('Este borrador no puede reorganizar o unir PDF con formularios, marcadores, etiquetas o anotaciones.');
      }
      const output = await PDFDocument.create();
      for (const entry of pages) {
        const [page] = await output.copyPages(entry.source.document, [entry.index]);
        page.setRotation(degrees((page.getRotation().angle + entry.rotation) % 360));
        output.addPage(page);
      }
      return output.save();
    }
  };
}
