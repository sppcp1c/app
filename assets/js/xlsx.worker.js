/**
 * Lee libros de Excel fuera del hilo principal: un archivo defectuoso no puede
 * bloquear la pantalla ni acceder a la página, y se puede interrumpir.
 */
importScripts('../vendor/xlsx.full.min.js');
let libro;
const MAX_COLUMNAS = 200;

onmessage = ({ data }) => {
  try {
    if (data.bytes) {
      libro = XLSX.read(data.bytes, { type: 'array', dense: true, cellFormula: false, cellHTML: false, cellDates: false });
      const ocultas = (libro.Workbook?.Sheets || []).map((h) => h.Hidden);
      postMessage({ hojas: libro.SheetNames.filter((n, i) => !ocultas[i]) });
      return;
    }
    const h = libro.Sheets[data.hoja], filas = h?.['!data'] || [];
    let ultima = filas.length, columnas = 0;
    const llena = (c) => c && c.v !== undefined && c.v !== '';
    while (ultima && !(filas[ultima - 1] || []).some(llena)) ultima--;
    for (let i = 0; i < ultima; i++) { const f = filas[i] || []; for (let j = f.length; j > columnas; j--) if (llena(f[j - 1])) { columnas = j; break; } }
    const visibles = Math.min(columnas, MAX_COLUMNAS), salida = [];
    for (let i = data.desde; i < Math.min(ultima, data.desde + data.cantidad); i++) {
      salida.push(Array.from({ length: visibles }, (_, j) => {
        const c = (filas[i] || [])[j];
        return llena(c) ? { t: c.w ?? String(c.v), n: c.t === 'n' } : null;
      }));
    }
    postMessage({ filas: salida, totalFilas: ultima, columnas: visibles, totalColumnas: columnas, letras: Array.from({ length: visibles }, (_, j) => XLSX.utils.encode_col(j)) });
  } catch (e) {
    postMessage({ error: String(e?.message || e) });
  }
};
