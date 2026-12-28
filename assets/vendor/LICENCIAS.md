# Bibliotecas incluidas (copias sin modificar de npm)

| Biblioteca | Paquete y versión | Licencia | Uso |
|---|---|---|---|
| PDF.js | pdfjs-dist 6.5.438 (compilación legacy) | Apache-2.0 | Visor PDF |
| Mammoth.js | mammoth 1.13.1 | BSD-2-Clause | Visor DOCX |
| SheetJS | @e965/xlsx 0.20.3 | Apache-2.0 | Visor XLS y XLSX |
| DOMPurify | dompurify 3.5.2 | MPL-2.0 o Apache-2.0 | Limpieza del HTML de los DOCX |
| Lucide | lucide 1.96.0 | ISC | Iconos |

El paquete oficial `xlsx` de npm quedó detenido en la 0.18.5, con vulnerabilidades conocidas. `@e965/xlsx`
es una republicación de la versión corregida 0.20.3 hecha por un tercero. Puede reemplazar el archivo por el
oficial, descargado de https://cdn.sheetjs.com/.
