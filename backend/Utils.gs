/**
 * COORDINACIÓN — Utils.gs
 * Respuestas, validación de entradas, hash y caché.
 */

function _json(objeto) {
  return ContentService.createTextOutput(JSON.stringify(objeto)).setMimeType(ContentService.MimeType.JSON);
}

/** Error previsto: su mensaje se muestra al usuario. Cualquier otro error se informa de forma genérica. */
function _error(mensaje, codigo, datos) {
  const e = new Error(mensaje);
  e.previsto = true;
  e.codigo = codigo || 'VALIDACION';
  e.datos = datos;
  return e;
}

/* ---------- Validación ---------- */

function _texto(valor, campo, maximo, obligatorio) {
  if (valor !== undefined && valor !== null && typeof valor === 'object') throw _error(campo + ' no es válido.');
  const t = String(valor === undefined || valor === null ? '' : valor)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B]/g, '').trim();
  if (obligatorio && !t) throw _error(campo + ' es obligatorio.');
  if (t.length > maximo) throw _error(campo + ' supera los ' + maximo + ' caracteres.');
  return t;
}

function _entero(valor, campo, minimo, maximo) {
  const n = Number(valor);
  if (valor === '' || valor === null || valor === undefined || !Number.isInteger(n) || n < minimo || n > maximo) {
    throw _error(campo + ' debe ser un número entero entre ' + minimo + ' y ' + maximo + '.');
  }
  return n;
}

function _opcion(valor, campo, opciones) {
  if (opciones.indexOf(valor) === -1) throw _error(campo + ' no es válido.');
  return valor;
}

function _id(valor, campo) {
  const t = String(valor || '');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(t)) throw _error((campo || 'El identificador') + ' no es válido.');
  return t.toLowerCase();
}

/** Fecha AAAA-MM-DD real (rechaza 2025-02-31). */
function _fecha(valor, campo) {
  const t = _texto(valor, campo, 10, false);
  if (!t) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  const d = m && new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (!d || d.toISOString().slice(0, 10) !== t) throw _error(campo + ' no es una fecha válida.');
  return t;
}

function _anioActual() {
  return Number(Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy'));
}

/** Día local (AAAA-MM-DD) de una marca ISO, para filtrar por fecha según la zona horaria del proyecto. */
function _diaLocal(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return isNaN(d) ? '' : Utilities.formatDate(d, Session.getScriptTimeZone(), 'yyyy-MM-dd');
}

/** Minúsculas y sin acentos, para comparar. */
function _normalizar(t) {
  return String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/** Página de resultados. */
function _paginar(lista, p) {
  const tamanio = p.tamanioPagina ? _entero(p.tamanioPagina, 'Tamaño de página', 1, LIMITES.PAGINA_MAXIMA) : 20;
  const paginas = Math.max(1, Math.ceil(lista.length / tamanio));
  const pagina = Math.min(p.pagina ? _entero(p.pagina, 'Página', 1, 1000000) : 1, paginas);
  return { items: lista.slice((pagina - 1) * tamanio, pagina * tamanio), total: lista.length,
    pagina: pagina, paginas: paginas, tamanioPagina: tamanio };
}

/* ---------- Hash ---------- */

function _hex(bytes) {
  return Array.prototype.map.call(bytes, function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}

function _sha256Hex(texto) {
  return _hex(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, texto, Utilities.Charset.UTF_8));
}

const _K256 = new Int32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);
const _W256 = new Int32Array(64);

/** Función de compresión de SHA-256: actualiza `h` (8 palabras) con un bloque de 16 palabras. */
function _comprimir256(h, bloque) {
  const w = _W256, k = _K256;
  let i, x, y, t1, t2;
  for (i = 0; i < 16; i++) w[i] = bloque[i];
  for (; i < 64; i++) {
    x = w[i - 15]; y = w[i - 2];
    w[i] = (w[i - 16] + w[i - 7]
      + ((x >>> 7 | x << 25) ^ (x >>> 18 | x << 14) ^ (x >>> 3))
      + ((y >>> 17 | y << 15) ^ (y >>> 19 | y << 13) ^ (y >>> 10))) | 0;
  }
  let a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], j = h[7];
  for (i = 0; i < 64; i++) {
    t1 = (j + ((e >>> 6 | e << 26) ^ (e >>> 11 | e << 21) ^ (e >>> 25 | e << 7))
      + ((e & f) ^ (~e & g)) + k[i] + w[i]) | 0;
    t2 = (((a >>> 2 | a << 30) ^ (a >>> 13 | a << 19) ^ (a >>> 22 | a << 10))
      + ((a & b) ^ (a & c) ^ (b & c))) | 0;
    j = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
  }
  h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += j;
}

/**
 * PBKDF2-HMAC-SHA256 (RFC 8018) con salida de 32 bytes. Apps Script no lo ofrece de forma nativa.
 * La clave debe medir 64 bytes o menos y la sal 51 o menos (aquí: 32 y 32).
 */
function _pbkdf2(claveBytes, salBytes, iteraciones) {
  if (claveBytes.length > 64 || salBytes.length > 51) throw new Error('Entrada de PBKDF2 demasiado larga');
  const IV = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const palabras = function (bytes) {
    const p = new Int32Array(16);
    for (let i = 0; i < bytes.length; i++) p[i >> 2] |= (bytes[i] & 255) << (24 - (i % 4) * 8);
    return p;
  };
  const clave = palabras(claveBytes);
  const interno = Int32Array.from(IV), externo = Int32Array.from(IV);
  _comprimir256(interno, clave.map(function (x) { return x ^ 0x36363636; }));
  _comprimir256(externo, clave.map(function (x) { return x ^ 0x5c5c5c5c; }));

  // Primer mensaje: sal || 00000001 || relleno
  const n = salBytes.length;
  const bloque = palabras(Array.prototype.slice.call(salBytes).concat([0, 0, 0, 1, 0x80]));
  bloque[15] = (64 + n + 4) * 8;
  const resumen = new Int32Array(16);
  resumen[8] = 0x80000000 | 0;
  resumen[15] = (64 + 32) * 8;

  const h = new Int32Array(8), salida = new Int32Array(8);
  for (let i = 0; i < iteraciones; i++) {
    h.set(interno); _comprimir256(h, i === 0 ? bloque : resumen); resumen.set(h);
    h.set(externo); _comprimir256(h, resumen); resumen.set(h);
    for (let j = 0; j < 8; j++) salida[j] ^= h[j];
  }
  return Array.prototype.map.call(salida, function (x) { return ('0000000' + (x >>> 0).toString(16)).slice(-8); }).join('');
}

/** Comparación en tiempo constante. */
function _iguales(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/* ---------- Caché (CacheService admite 100 KB por clave: se comprime y se divide) ---------- */

function _cacheGuardar(clave, objeto, segundos) {
  try {
    const comprimido = Utilities.gzip(Utilities.newBlob(JSON.stringify(objeto), 'application/json'));
    const b64 = Utilities.base64Encode(comprimido.getBytes());
    const TROZO = 90000, n = Math.ceil(b64.length / TROZO);
    if (n > 60) return;
    const valores = {};
    for (let i = 0; i < n; i++) valores[clave + ':' + i] = b64.substr(i * TROZO, TROZO);
    valores[clave] = String(n);
    CacheService.getScriptCache().putAll(valores, segundos);
  } catch (e) {
    console.warn('Caché no disponible: ' + e.message);
  }
}

function _cacheLeer(clave) {
  try {
    const cache = CacheService.getScriptCache();
    const n = Number(cache.get(clave));
    if (!n) return null;
    const claves = [];
    for (let i = 0; i < n; i++) claves.push(clave + ':' + i);
    const partes = cache.getAll(claves);
    let b64 = '';
    for (let i = 0; i < n; i++) {
      if (!partes[claves[i]]) return null;
      b64 += partes[claves[i]];
    }
    const blob = Utilities.newBlob(Utilities.base64Decode(b64), 'application/x-gzip');
    return JSON.parse(Utilities.ungzip(blob).getDataAsString('UTF-8'));
  } catch (e) {
    return null;
  }
}
