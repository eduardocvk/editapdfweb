# EditaPDF Web

Editor local en el navegador. Abre PDF, JPG o PNG, combina sus páginas, cambia el orden, gira, duplica y elimina. Descarga el resultado como PDF.

Pulsa **Editar objetos**. Haz doble clic en un texto para cambiarlo o pulsa **Añadir texto** y elige dónde escribir. Confirma con Intro y arrastra texto o imágenes para moverlos. Arrastra el tirador azul de una imagen para ajustar su tamaño. El panel lateral permite introducir medidas, sustituir imágenes y eliminar objetos. El editor conserva la fuente del texto cuando admite los caracteres y prueba Helvetica si hace falta. La edición se limita a objetos independientes de la página. El texto de un escaneo forma parte de la imagen. Los originales firmados o cifrados se abren sin edición de objetos.

Las líneas partidas en fragmentos contiguos se seleccionan juntas. Al editar una línea agrupada se sustituye como texto real con Helvetica y se ajusta al ancho anterior. También puedes hacer doble clic en campos de texto, campos de selección simple y casillas AcroForm compatibles. Los formularios permanecen interactivos al descargar la copia.

## Desarrollo

Requiere Node.js 24. Ejecuta `npm ci`, `npm test`, `npm run build` y `npm start`. Abre http://127.0.0.1:4173. La carpeta `dist` se puede servir desde alojamiento estático, incluido GitHub Pages.

La aplicación lee los documentos en el navegador. Las dependencias, fuentes de respaldo y recursos del visor se sirven desde el mismo sitio. El servidor de desarrollo solo sirve archivos y escucha en la interfaz local. No se conecta a Google Drive.

La reorganización de documentos con campos, anotaciones, marcadores, destinos o etiquetas se rechaza. Una descarga sin cambios de un PDF conserva sus bytes. El guardado en Drive queda pendiente.

Código propio bajo AGPL-3.0-or-later. PDF.js (Apache-2.0) dibuja la vista previa, pdf-lib (MIT) organiza las páginas y PDFium WebAssembly, distribuido por EmbedPDF (MIT y avisos de PDFium), edita los objetos. La compilación incluye sus avisos.
