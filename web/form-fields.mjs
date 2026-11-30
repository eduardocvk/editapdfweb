export function createFormEditor({ PDFDocument, PDFName, PDFTextField, PDFDropdown, PDFOptionList, PDFCheckBox, StandardFonts }) {
  function fields(document, pageIndex) {
    if (!document.catalog.has(PDFName.of('AcroForm'))) return [];
    const form = document.getForm();
    if (form.hasXFA()) return [];
    const page = document.getPage(pageIndex);
    const annotations = page.node.Annots();
    const dictionaries = new Set();
    for (let index = 0; annotations && index < annotations.size(); index++) {
      dictionaries.add(document.context.lookup(annotations.get(index)));
    }
    const result = [];
    for (const field of form.getFields()) {
      const checkbox = field instanceof PDFCheckBox;
      const choice = field instanceof PDFOptionList || field instanceof PDFDropdown;
      if (!checkbox && !choice && !(field instanceof PDFTextField)) continue;
      if ((choice && field.isMultiselect()) || (field instanceof PDFTextField && field.isPassword())) continue;
      const name = field.getName();
      field.acroField.getWidgets().forEach((widget, widgetIndex) => {
        if (!dictionaries.has(widget.dict) || (widget.getFlags() & 35)) return;
        const { x, y, width, height } = widget.getRectangle();
        if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0) return;
        const text = checkbox ? '' : choice ? field.getSelected()[0] ?? '' : field.getText() ?? '';
        result.push({ key: `field:${name}:${widgetIndex}`, type: checkbox ? 7 : 1, name, text, x, y, width, height,
          form: true, textEditable: !checkbox, checked: checkbox && field.isChecked(),
          multiline: field instanceof PDFTextField && field.isMultiline() });
      });
    }
    return result;
  }

  async function update(bytes, pageIndex, item, value) {
    const document = await PDFDocument.load(bytes, { updateMetadata: false });
    if (!fields(document, pageIndex).some(field => field.key === item.key)) throw new Error('El campo ya no está disponible.');
    const field = document.getForm().getField(item.name);
    if (field instanceof PDFCheckBox) {
      if (value) field.check(); else field.uncheck();
      field.updateAppearances();
    } else {
      if (field instanceof PDFTextField) {
        field.setText(value);
      } else {
        if (!value.trim()) throw new Error('Escribe un valor para el campo de selección.');
        const options = field.getOptions();
        if (!options.includes(value)) {
          if (options.length === 1) field.setOptions([value]);
          else if (!(field instanceof PDFDropdown && field.isEditable())) {
            throw new Error('Usa una opción del campo: ' + options.join(', '));
          }
        }
        field.select(value);
      }
      const font = await document.embedFont(StandardFonts.Helvetica);
      field.updateAppearances(font);
    }
    const output = await document.save({ updateFieldAppearances: false });
    const saved = await PDFDocument.load(output, { updateMetadata: false });
    const updated = fields(saved, pageIndex).find(field => field.key === item.key);
    if (!updated || (item.type === 7 ? updated.checked !== value : updated.text !== value)) {
      throw new Error('No se pudo conservar el valor del formulario al guardar.');
    }
    return { bytes: output, changedKey: item.key };
  }
  return { fields, update };
}
