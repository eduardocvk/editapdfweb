# EditaPDF Web

Prototipo de edición local en el navegador. Abre PDF, JPG o PNG, combina sus páginas, cambia el orden, gira, duplica y elimina. Descarga el resultado como PDF.

## Desarrollo

Requiere Node.js 24. Ejecuta `npm ci`, `npm test`, `npm run build` y `npm start`. Abre http://127.0.0.1:4173. La carpeta `dist` se puede servir desde alojamiento estático, incluido GitHub Pages.

La aplicación lee los documentos en el navegador. Las dependencias, fuentes de respaldo y recursos del visor se sirven desde el mismo sitio. El servidor de desarrollo solo sirve archivos y escucha en la interfaz local. No se conecta a Google Drive.

La reorganización de documentos con campos, anotaciones, marcadores, destinos o etiquetas se rechaza. Una descarga sin cambios de un PDF conserva sus bytes. La edición de texto original y el guardado en Drive quedan pendientes.

Código propio bajo AGPL-3.0-or-later. PDF.js (Apache-2.0) dibuja la vista previa y pdf-lib (MIT) crea los PDF. La compilación incluye sus avisos.
