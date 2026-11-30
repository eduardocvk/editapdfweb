// PDFium handles and buffers are owned by a single operation.
export function createObjectEngine(api) {
  class FontEditError extends Error {}
  const canEditText = mode => mode >= 0 && mode <= 2;
  const memory = api.pdfium;
  const { malloc, free } = memory.wasmExports;
  api.FPDF_InitLibrary();

  function buffer(size, callback) {
    const address = malloc(Math.max(1, size));
    if (!address) throw new Error('No hay memoria suficiente para editar la página.');
    try { return callback(address); }
    finally { free(address); }
  }

  function requireResult(success, message) {
    if (!success) throw new Error(message);
  }

  function withPage(bytes, index, callback) {
    return buffer(bytes.length, address => {
      memory.HEAPU8.set(bytes, address);
      const document = api.FPDF_LoadMemDocument(address, bytes.length, '');
      requireResult(document, 'PDFium no pudo abrir el documento.');
      try {
        const page = api.FPDF_LoadPage(document, index);
        requireResult(page, 'PDFium no pudo abrir la página.');
        try { return callback(document, page); }
        finally { api.FPDF_ClosePage(page); }
      } finally { api.FPDF_CloseDocument(document); }
    });
  }

  function textOf(object, textPage) {
    const size = api.FPDFTextObj_GetText(object, textPage, 0, 0);
    if (!size) return '';
    return buffer(size, address => {
      const length = api.FPDFTextObj_GetText(object, textPage, address, size);
      return length > 2 ? memory.UTF16ToString(address, length) : '';
    });
  }

  function boundsOf(object) {
    return buffer(16, address => {
      if (!api.FPDFPageObj_GetBounds(object, address, address + 4, address + 8, address + 12)) return null;
      return Array.from({ length: 4 }, (_, i) => memory.getValue(address + i * 4, 'float'));
    });
  }

  function inspect(bytes, index) {
    return withPage(bytes, index, (document, page) => {
      if (api.FPDF_GetSignatureCount(document) > 0 || api.FPDF_GetSecurityHandlerRevision(document) >= 0) {
        throw new Error('Este documento está firmado o protegido.');
      }
      const textPage = api.FPDFText_LoadPage(page);
      const items = [];
      try {
        for (let key = 0; key < api.FPDFPage_CountObjects(page); key++) {
          const object = api.FPDFPage_GetObject(page, key);
          const type = api.FPDFPageObj_GetType(object);
          if (type !== 1 && type !== 3) continue;
          const bounds = boundsOf(object);
          if (!bounds?.every(Number.isFinite)) continue;
          const [x, y, right, top] = bounds;
          if (right <= x || top <= y) continue;
          const text = type === 1 && textPage ? textOf(object, textPage) : '';
          const geometry = type === 1 ? buffer(24, address => {
            const size = api.FPDFTextObj_GetFontSize(object, address) ? memory.getValue(address, 'float') : top - y;
            if (!api.FPDFPageObj_GetMatrix(object, address)) return {};
            const horizontal = Math.abs(memory.getValue(address + 4, 'float')) < .01 &&
              Math.abs(memory.getValue(address + 8, 'float')) < .01;
            return { baseline: memory.getValue(address + 20, 'float'), size: size * Math.abs(memory.getValue(address, 'float')), horizontal };
          }) : {};
          items.push({ key, type, text, x, y, width: right - x, height: top - y, ...geometry,
            textEditable: type === 1 && canEditText(api.FPDFTextObj_GetTextRenderMode(object)) });
        }
        return items;
      } finally { if (textPage) api.FPDFText_ClosePage(textPage); }
    });
  }

  function setText(object, text) {
    requireResult(text.trim() && !/[\r\n\t\0]/.test(text), 'Escribe una línea de texto o usa Eliminar.');
    buffer((text.length + 1) * 2, address => {
      memory.stringToUTF16(text, address, (text.length + 1) * 2);
      if (!api.FPDFText_SetText(object, address)) throw new FontEditError('La fuente no admite estos caracteres.');
    });
  }

  function setImage(object, page, image) {
    const { width, height, bgra } = image;
    buffer(bgra.length, address => {
      memory.HEAPU8.set(bgra, address);
      const bitmap = api.FPDFBitmap_CreateEx(width, height, 4, address, width * 4);
      requireResult(bitmap, 'No se pudo preparar la imagen.');
      try {
        requireResult(api.FPDFImageObj_SetBitmap(0, 0, object, bitmap), 'No se pudo guardar la imagen.');
      } finally { api.FPDFBitmap_Destroy(bitmap); }
    });
  }

  function save(document) {
    const writer = api.PDFiumExt_OpenFileWriter();
    requireResult(writer, 'No se pudo preparar la copia PDF.');
    try {
      requireResult(api.PDFiumExt_SaveAsCopy(document, writer), 'No se pudo crear la copia PDF.');
      const size = api.PDFiumExt_GetFileWriterSize(writer);
      requireResult(size > 0, 'La copia PDF está vacía.');
      return buffer(size, address => {
        requireResult(api.PDFiumExt_GetFileWriterData(writer, address, size), 'No se pudo leer la copia PDF.');
        return memory.HEAPU8.slice(address, address + size);
      });
    } finally { api.PDFiumExt_CloseFileWriter(writer); }
  }

  function replaceFont(document, page, old, key, text, width) {
    const replacement = buffer(24, address => {
      requireResult(api.FPDFTextObj_GetFontSize(old, address), 'No se pudo leer el tamaño del texto.');
      const size = memory.getValue(address, 'float');
      const object = api.FPDFPageObj_NewTextObj(document, 'Helvetica', size);
      requireResult(object, 'No se pudo cargar una fuente de sustitución.');
      try {
        setText(object, text);
        const mode = api.FPDFTextObj_GetTextRenderMode(old);
        requireResult(api.FPDFPageObj_GetMatrix(old, address) && api.FPDFPageObj_SetMatrix(object, address) &&
          api.FPDFTextObj_SetTextRenderMode(object, mode), 'No se pudo conservar la posición o el estilo del texto.');
        const color = getter => getter(old, address, address + 4, address + 8, address + 12)
          ? Array.from({ length: 4 }, (_, i) => memory.getValue(address + i * 4, 'i32')) : null;
        const fill = color(api.FPDFPageObj_GetFillColor);
        if (fill) api.FPDFPageObj_SetFillColor(object, ...fill);
        const stroke = color(api.FPDFPageObj_GetStrokeColor);
        if (stroke) api.FPDFPageObj_SetStrokeColor(object, ...stroke);
        if (api.FPDFPageObj_GetStrokeWidth(old, address)) {
          api.FPDFPageObj_SetStrokeWidth(object, memory.getValue(address, 'float'));
        }
        const bounds = boundsOf(object);
        if (width && bounds && bounds[2] - bounds[0] > width) {
          const scale = width / (bounds[2] - bounds[0]);
          api.FPDFPageObj_Transform(object, scale, 0, 0, 1, bounds[0] * (1 - scale), 0);
        }
        return object;
      } catch (error) { api.FPDFPageObj_Destroy(object); throw error; }
    });
    if (!api.FPDFPage_InsertObjectAtIndex(page, replacement, key)) {
      api.FPDFPageObj_Destroy(replacement);
      throw new Error('No se pudo sustituir el texto.');
    }
    requireResult(api.FPDFPage_RemoveObject(page, old), 'No se pudo retirar el texto original.');
    api.FPDFPageObj_Destroy(old);
  }

  function editOnce(bytes, index, change, substitute) {
    const { action, item } = change;
    let changedKey = item?.key;
    const output = withPage(bytes, index, (document, page) => {
      requireResult(api.FPDF_GetSignatureCount(document) === 0 && api.FPDF_GetSecurityHandlerRevision(document) < 0,
        'Este documento está firmado o protegido.');
      const adding = action === 'addText' || action === 'addImage';
      const members = item?.members?.map(key => api.FPDFPage_GetObject(page, key));
      let object = adding
        ? (action === 'addText' ? api.FPDFPageObj_NewTextObj(document, 'Helvetica', change.size)
          : api.FPDFPageObj_NewImageObj(document))
        : api.FPDFPage_GetObject(page, item.key);
      requireResult(object && (adding || item.type === api.FPDFPageObj_GetType(object)), 'El objeto ya no está disponible.');
      if (members) requireResult(members.every(member => member && api.FPDFPageObj_GetType(member) === 1),
        'La selección de texto ya no está disponible.');
      try {
        if (action === 'remove') {
          for (const member of members ?? [object]) {
            requireResult(api.FPDFPage_RemoveObject(page, member), 'No se pudo eliminar el objeto.');
            api.FPDFPageObj_Destroy(member);
          }
        } else if (action === 'text' || action === 'addText') {
          if (!adding && !canEditText(api.FPDFTextObj_GetTextRenderMode(object))) {
            throw new Error('Este objeto usa una máscara de texto y no admite modificación.');
          }
          if (substitute) {
            replaceFont(document, page, object, item.key, change.text, members && item.width);
            for (const member of members?.filter(member => member !== object) ?? []) {
              requireResult(api.FPDFPage_RemoveObject(page, member), 'No se pudo sustituir la línea completa.');
              api.FPDFPageObj_Destroy(member);
            }
            if (members) changedKey -= item.members.filter(key => key < item.key).length;
          }
          else setText(object, change.text);
          if (adding) api.FPDFPageObj_Transform(object, 1, 0, 0, 1, change.x, change.y);
        } else if (action === 'image' || action === 'addImage') {
          setImage(object, page, change.image);
          if (adding) api.FPDFPageObj_Transform(object, change.width, 0, 0, change.height, change.x, change.y);
        } else if (action === 'position') {
          const sx = item.type === 3 ? change.width / item.width : 1;
          const sy = item.type === 3 ? change.height / item.height : 1;
          requireResult([sx, sy, change.x, change.y].every(Number.isFinite) && sx > 0 && sy > 0, 'Revisa las medidas.');
          for (const member of members ?? [object]) {
            api.FPDFPageObj_Transform(member, sx, 0, 0, sy, change.x - item.x * sx, change.y - item.y * sy);
          }
        } else {
          throw new Error('Operación desconocida.');
        }
        if (adding) {
          changedKey = api.FPDFPage_CountObjects(page);
          api.FPDFPage_InsertObject(page, object);
          object = 0;
        }
        requireResult(api.FPDFPage_GenerateContent(page), 'No se pudo guardar el contenido de la página.');
        return save(document);
      } finally { if (adding && object) api.FPDFPageObj_Destroy(object); }
    });
    const updated = inspect(output, index);
    if (action === 'text' || action === 'addText') {
      if (updated.find(entry => entry.key === changedKey)?.text.trim() !== change.text.trim()) {
        throw new FontEditError('La fuente no conserva todos los caracteres. El cambio no se ha aplicado.');
      }
    }
    return { bytes: output, items: updated, substitutedFont: substitute, changedKey };
  }

  function edit(bytes, index, change) {
    if (change.action === 'text' && change.item.members) return editOnce(bytes, index, change, true);
    try { return editOnce(bytes, index, change, false); }
    catch (error) {
      if (change.action !== 'text' || !(error instanceof FontEditError)) throw error;
      return editOnce(bytes, index, change, true);
    }
  }

  return { inspect, edit };
}
