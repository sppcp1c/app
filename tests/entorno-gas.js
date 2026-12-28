/**
 * SÓLO PARA PRUEBAS. Emula en memoria los servicios de Google que usa el backend, para
 * ejecutar los .gs reales sin tocar una cuenta de Google. No forma parte del sistema.
 */
const fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto'), zlib = require('zlib');

const firmar = (b) => Array.from(new Int8Array(b.buffer, b.byteOffset, b.length));
const aBuffer = (x) => (typeof x === 'string' ? Buffer.from(x, 'utf8') : Buffer.from(x.map((n) => n & 255)));

function crearEntorno() {
  const props = {}, cache = new Map(), archivos = new Map(), carpetas = new Map(), planillas = new Map(), sesiones = new Map();
  const logs = [], fallas = { fragmento: 0, conversion: false, busqueda: false };
  let bloqueado = false, conteo = 0;
  const nuevoId = (p) => p + (++conteo) + crypto.randomBytes(6).toString('hex');

  /* ---- Sheets: imita la conversión automática de Sheets (números, fechas, fórmulas) ---- */
  class Hoja {
    constructor(n) { this.nombre = n; this.celdas = []; this.fmt = {}; this.maxF = 1000; this.maxC = 26; }
    getLastRow() { for (let i = this.celdas.length; i > 0; i--) if ((this.celdas[i - 1] || []).some((v) => v !== '' && v !== undefined)) return i; return 0; }
    getLastColumn() { return this.celdas.reduce((m, f) => { let n = 0; (f || []).forEach((v, i) => { if (v !== '' && v !== undefined) n = i + 1; }); return Math.max(m, n); }, 0); }
    getMaxRows() { return this.maxF; } getMaxColumns() { return this.maxC; }
    insertRowsAfter(_, n) { this.maxF += n; } insertColumnsAfter(_, n) { this.maxC += n; }
    setFrozenRows() {} deleteRow(n) { this.celdas.splice(n - 1, 1); }
    getDataRange() { return this.getRange(1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn())); }
    getRange(f, c, nf = 1, nc = 1) {
      if (f < 1 || c < 1 || nf < 1 || nc < 1) throw new Error('Rango inválido');
      const h = this;
      const r = {
        getValues: () => Array.from({ length: nf }, (_, i) => Array.from({ length: nc }, (_, j) => { const v = (h.celdas[f - 1 + i] || [])[c - 1 + j]; return v === undefined ? '' : v; })),
        setNumberFormat: (x) => { for (let i = 0; i < nf; i++) for (let j = 0; j < nc; j++) h.fmt[(f + i) + ',' + (c + j)] = x; return r; },
        setFontWeight: () => r,
        setValues: (v) => {
          if (f + nf - 1 > h.maxF || c + nc - 1 > h.maxC) throw new Error('Fuera de los límites de la hoja');
          if (v.length !== nf || v.some((x) => x.length !== nc)) throw new Error('Dimensiones incorrectas');
          v.forEach((fila, i) => fila.forEach((x, j) => {
            const fr = f - 1 + i, co = c - 1 + j;
            while (h.celdas.length <= fr) h.celdas.push([]);
            if (typeof x === 'string') {
              if (x[0] === '=') x = '#FORMULA!';
              else if (h.fmt[(fr + 1) + ',' + (co + 1)] !== '@') {
                if (/^\d+$/.test(x)) x = Number(x); else if (/^\d{1,4}[-/]\d{1,2}([-/]\d{1,2})?$/.test(x)) x = new Date(x);
              }
              if (typeof x === 'string' && x.length > 50000) throw new Error('Celda demasiado larga');
            }
            h.celdas[fr][co] = x;
          }));
          return r;
        }
      };
      return r;
    }
  }
  class Planilla {
    constructor(id) { this.id = id; this.hojas = [new Hoja('Hoja 1')]; }
    getId() { return this.id; } getUrl() { return 'mem://' + this.id; }
    getSheetByName(n) { return this.hojas.find((h) => h.nombre === n) || null; }
    insertSheet(n) { const h = new Hoja(n); this.hojas.push(h); return h; }
  }

  /* ---- Drive ---- */
  const iterador = (l) => { let i = 0; return { hasNext: () => i < l.length, next: () => l[i++] }; };
  const archivo = (id) => {
    const a = archivos.get(id); if (!a) throw new Error('Archivo inexistente');
    return { getId: () => id, moveTo: (c) => { a.padre = c.getId(); }, setTrashed: (v) => { a.papelera = v; }, getDateCreated: () => a.creado };
  };
  const carpeta = (id) => {
    const c = carpetas.get(id); if (!c) throw new Error('Carpeta inexistente');
    const hijas = () => [...carpetas].filter(([, x]) => x.padre === id);
    return {
      getId: () => id, getName: () => c.nombre, getUrl: () => 'mem://' + id, getSharingAccess: () => c.acceso,
      createFolder: (n) => crearCarpeta(n, id),
      getFoldersByName: (n) => iterador(hijas().filter(([, x]) => x.nombre === n).map(([k]) => carpeta(k))),
      getFolders: () => iterador(hijas().map(([k]) => carpeta(k))),
      getFiles: () => iterador([...archivos].filter(([, a]) => a.padre === id && !a.papelera).map(([k]) => archivo(k)))
    };
  };
  const crearCarpeta = (nombre, padre) => { const id = nuevoId('carp'); carpetas.set(id, { nombre, padre, acceso: 'PRIVATE' }); return carpeta(id); };

  const respuesta = (codigo, cuerpo = '', headers = {}) => {
    const b = Buffer.isBuffer(cuerpo) ? cuerpo : Buffer.from(typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo));
    return { getResponseCode: () => codigo, getContentText: () => b.toString('utf8'), getContent: () => firmar(b), getHeaders: () => headers };
  };
  function fetch(url, o) {
    const u = new URL(url), m = o.method.toLowerCase(), h = o.headers || {};
    if (h.Authorization !== 'Bearer token-de-prueba') return respuesta(401);
    if (u.hostname === 'sesion.prueba') {
      const s = sesiones.get(u.pathname);
      if (!s) return respuesta(404);
      if (m === 'delete') { sesiones.delete(u.pathname); return respuesta(499); }
      const r = /^bytes (?:(\d+)-(\d+)|\*)\/(\d+)$/.exec(h['Content-Range']);
      if (!r || Number(r[3]) !== s.total) return respuesta(400);
      const estado = () => s.fileId ? respuesta(200, { id: s.fileId }) : respuesta(308, '', s.datos.length ? { Range: 'bytes=0-' + (s.datos.length - 1) } : {});
      if (r[1] === undefined) return estado();
      if (fallas.fragmento-- > 0) return respuesta(503, 'falla simulada');
      const b = aBuffer(o.payload);
      if (Number(r[1]) !== s.datos.length || b.length !== r[2] - r[1] + 1) return respuesta(400);
      if (s.datos.length + b.length < s.total && b.length % 262144) return respuesta(400);
      s.datos = Buffer.concat([s.datos, b]);
      if (s.datos.length === s.total) {
        s.fileId = nuevoId('arch');
        archivos.set(s.fileId, { nombre: s.meta.name, mime: s.meta.mimeType, padre: s.meta.parents[0], datos: s.datos, creado: new Date(), papelera: false });
      }
      return estado();
    }
    if (u.pathname.startsWith('/upload/')) {
      const p = '/' + nuevoId('ses');
      sesiones.set(p, { meta: JSON.parse(o.payload), total: Number(h['X-Upload-Content-Length']), datos: Buffer.alloc(0) });
      return respuesta(200, '', { Location: 'https://sesion.prueba' + p });
    }
    const partes = u.pathname.replace('/drive/v3/files', '').split('/').filter(Boolean);
    if (!partes.length) {
      if (fallas.busqueda) return respuesta(500);
      const q = u.searchParams.get('q');
      const padres = [...q.matchAll(/'([^']+)' in parents/g)].map((x) => x[1]);
      const ts = [...q.matchAll(/fullText contains '((?:\\.|[^'\\])*)'/g)].map((x) => x[1].replace(/\\(.)/g, '$1').toLowerCase());
      const files = [...archivos].filter(([, a]) => !a.papelera && padres.includes(a.padre) && ts.every((t) => a.datos.toString('utf8').toLowerCase().includes(t))).map(([id]) => ({ id }));
      return respuesta(200, { files });
    }
    const a = archivos.get(partes[0]);
    if (!a) return respuesta(404);
    if (m === 'delete') { archivos.delete(partes[0]); return respuesta(204); }
    if (partes[1] === 'copy') { if (fallas.conversion) return respuesta(400); const id = nuevoId('copia'); archivos.set(id, { ...a, padre: JSON.parse(o.payload).parents[0], copia: true }); return respuesta(200, { id }); }
    if (partes[1] === 'export') return respuesta(200, entorno.pdfConvertido);
    if (u.searchParams.get('alt') === 'media') {
      const r = /bytes=(\d+)-(\d+)/.exec(h.Range);
      return respuesta(206, a.datos.subarray(Number(r[1]), Number(r[2]) + 1));
    }
    return respuesta(200, { id: partes[0], size: String(a.datos.length), sha256Checksum: crypto.createHash('sha256').update(a.datos).digest('hex') });
  }

  const blob = (d) => { const b = Buffer.isBuffer(d) ? d : aBuffer(d); return { getBytes: () => firmar(b), getDataAsString: () => b.toString('utf8'), _b: b }; };
  const vence = (k) => { const v = cache.get(k); if (v && v.t < Date.now()) { cache.delete(k); return null; } return v ? v.v : null; };
  const poner = (k, v, s) => {
    if (k.length > 250) throw new Error('Clave de caché larga'); if (typeof v !== 'string') throw new Error('Caché: sólo texto');
    if (Buffer.byteLength(v) > 102400) throw new Error('Caché: valor muy grande'); if (s > 21600) throw new Error('Caché: TTL'); cache.set(k, { v, t: Date.now() + s * 1000 });
  };
  const ctx = {
    console: { log: (m) => logs.push(m), warn: (m) => logs.push(m), error: (m) => logs.push('ERROR ' + m) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = v; } }) },
    CacheService: { getScriptCache: () => ({
      get: vence, put: poner, remove: (k) => cache.delete(k), putAll: (o, s) => Object.keys(o).forEach((k) => poner(k, o[k], s)),
      getAll: (ks) => Object.fromEntries(ks.map((k) => [k, vence(k)]).filter(([, v]) => v !== null)) }) },
    LockService: { getScriptLock: () => ({ tryLock: () => { if (bloqueado) throw new Error('Bloqueo anidado'); bloqueado = true; return true; }, releaseLock: () => { bloqueado = false; } }) },
    SpreadsheetApp: { create: () => { const p = new Planilla(nuevoId('plan')); planillas.set(p.id, p); return p; }, openById: (id) => { if (!planillas.has(id)) throw new Error('no'); return planillas.get(id); }, flush() {} },
    DriveApp: { Access: { PRIVATE: 'PRIVATE' }, createFolder: (n) => crearCarpeta(n, 'raiz'), getFolderById: carpeta, getFileById: archivo },
    ScriptApp: { getOAuthToken: () => 'token-de-prueba' }, UrlFetchApp: { fetch },
    Session: { getScriptTimeZone: () => 'America/Argentina/Buenos_Aires' },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (t) => ({ texto: t, setMimeType() { return this; } }) },
    Utilities: {
      DigestAlgorithm: { SHA_256: 1 }, Charset: { UTF_8: 1 }, getUuid: () => crypto.randomUUID(), sleep() {},
      computeDigest: (_, t) => firmar(crypto.createHash('sha256').update(t).digest()),
      computeHmacSha256Signature: (v, k) => firmar(crypto.createHmac('sha256', k).update(v).digest()),
      base64Encode: (b) => aBuffer(b).toString('base64'), base64Decode: (s) => { if (!/^[A-Za-z0-9+/]*=*$/.test(s)) throw new Error('b64'); return firmar(Buffer.from(s, 'base64')); },
      newBlob: blob, gzip: (b) => blob(zlib.gzipSync(b._b)), ungzip: (b) => blob(zlib.gunzipSync(b._b)),
      formatDate: (d, z, f) => { const s = new Intl.DateTimeFormat('en-CA', { timeZone: z, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d); return f === 'yyyy' ? s.slice(0, 4) : s; }
    }
  };
  vm.createContext(ctx);
  const dir = path.join(__dirname, '..', 'backend');
  vm.runInContext(fs.readdirSync(dir).filter((f) => f.endsWith('.gs')).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n'), ctx);

  const entorno = {
    ctx, props, cache, archivos, carpetas, planillas, logs, fallas, pdfConvertido: Buffer.from('%PDF-1.4 convertido'),
    post: (contenido) => ctx.doPost({ postData: { contents: contenido } }).texto,
    api: (accion, datos, token) => JSON.parse(entorno.post(JSON.stringify({ accion, token, datos }))),
    hoja: (n) => [...planillas.values()][0].getSheetByName(n)
  };
  return entorno;
}
module.exports = { crearEntorno };
