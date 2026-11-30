# EditaPDF Web

Editor local en el navegador. Abre PDF, JPG o PNG, combina sus páginas, cambia el orden, gira, duplica y elimina. Descarga el resultado como PDF.

Pulsa **Editar objetos** y selecciona un objeto en la página o en la lista. Puedes editar texto existente si su fuente acepta los caracteres, moverlo o eliminarlo. Puedes añadir texto y añadir, sustituir, mover, redimensionar o eliminar imágenes. La edición se limita a objetos independientes de la página. El texto de un escaneo forma parte de la imagen. Los originales firmados o cifrados se abren sin edición de objetos.

## Desarrollo

Requiere Node.js 24. Ejecuta `npm ci`, `npm test`, `npm run build` y `npm start`. Abre http://127.0.0.1:4173. La carpeta `dist` se puede servir desde alojamiento estático, incluido GitHub Pages.

La aplicación lee los documentos en el navegador. Las dependencias, fuentes de respaldo y recursos del visor se sirven desde el mismo sitio. El servidor de desarrollo solo sirve archivos y escucha en la interfaz local. No se conecta a Google Drive.

La reorganización de documentos con campos, anotaciones, marcadores, destinos o etiquetas se rechaza. Una descarga sin cambios de un PDF conserva sus bytes. El guardado en Drive queda pendiente.

Código propio bajo AGPL-3.0-or-later. PDF.js (Apache-2.0) dibuja la vista previa, pdf-lib (MIT) organiza las páginas y PDFium WebAssembly, distribuido por EmbedPDF (MIT y avisos de PDFium), edita los objetos. La compilación incluye sus avisos.
