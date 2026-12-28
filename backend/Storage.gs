/**
 * COORDINACIÓN — Storage.gs
 * Archivos en Google Drive privado. Los ID y enlaces de Drive nunca salen del backend.
 *
 * Carga: sesión reanudable de Drive, por fragmentos. Cada fragmento pasa por este backend
 * (validado y autenticado), por lo que un archivo grande no choca con el límite de 50 MB
 * por solicitud de Apps Script.
 * Lectura: por rangos de bytes, con el mismo criterio.
 */

const _DRIVE = 'https://www.googleapis.com/drive/v3/files';
const _DRIVE_CARGA = 'https://www.googleapis.com/upload/drive/v3/files';
const CARPETA_TEMPORAL = '_temporal';
const CARPETA_PAPELERA = '_papelera';

function _pedirDrive(metodo, url, opciones) {
  const o = opciones || {};
  const pedido = {
    method: metodo, muteHttpExceptions: true, followRedirects: false,
    headers: Object.assign({ Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, o.headers || {})
  };
  if (o.json) {
    pedido.contentType = 'application/json; charset=UTF-8';
    pedido.payload = JSON.stringify(o.json);
  } else if (o.bytes) {
    pedido.contentType = o.tipo;
    pedido.payload = o.bytes;
  }
  return UrlFetchApp.fetch(url, pedido);
}

function _exigirOk(resp, tarea) {
  const c = resp.getResponseCode();
  if (c >= 200 && c < 300) return resp;
  console.error('Drive ' + c + ' al ' + tarea + ': ' + resp.getContentText().slice(0, 500));
  if (c === 404) throw _error('El archivo no se encuentra en el almacenamiento.', 'NO_ENCONTRADO');
  if (c === 403 || c === 429) throw _error('Google Drive rechazó la operación al ' + tarea + ' (permiso, cuota o espacio). Avise al administrador.', 'DRIVE');
  throw _error('Google Drive no pudo ' + tarea + '. Intente nuevamente.', 'DRIVE');
}

function _encabezado(resp, nombre) {
  const h = resp.getHeaders();
  const k = Object.keys(h).filter(function (x) { return x.toLowerCase() === nombre; })[0];
  return k ? String(h[k]) : '';
}

/* ---------- Carpetas ---------- */

function _carpetaRaiz() {
  return DriveApp.getFolderById(_propObligatoria('DRIVE_FOLDER_ID'));
}

/** Subcarpeta de la carpeta privada; la crea si falta. Llamar dentro de _conBloqueo si puede no existir. */
function _subcarpeta(nombre) {
  const cache = CacheService.getScriptCache();
  const clave = 'f:' + _propObligatoria('DRIVE_FOLDER_ID') + ':' + nombre;
  const id = cache.get(clave);
  if (id) return id;
  const raiz = _carpetaRaiz();
  const it = raiz.getFoldersByName(nombre);
  const carpeta = it.hasNext() ? it.next() : raiz.createFolder(nombre);
  cache.put(clave, carpeta.getId(), 21600);
  return carpeta.getId();
}

function _moverArchivo(fileId, nombreCarpeta) {
  DriveApp.getFileById(fileId).moveTo(DriveApp.getFolderById(_subcarpeta(nombreCarpeta)));
}

/** _setup() se niega a continuar si la carpeta de documentos está compartida por enlace. */
function _verificarCarpetaPrivada() {
  const raiz = _carpetaRaiz();
  let acceso;
  try {
    acceso = raiz.getSharingAccess();
  } catch (e) {
    console.warn('No se pudo comprobar el uso compartido de la carpeta (¿unidad compartida?). Verifíquelo a mano.');
  }
  if (acceso && acceso !== DriveApp.Access.PRIVATE) {
    throw _error('La carpeta de documentos está compartida por enlace. Déjela en «Restringido» y vuelva a ejecutar _setup().', 'CONFIG');
  }
  _subcarpeta(CARPETA_TEMPORAL);
  _subcarpeta(CARPETA_PAPELERA);
}

/* ---------- Carga ---------- */

/** Abre una sesión reanudable y devuelve su URI (secreta: autoriza a escribir). */
function _abrirCarga(nombre, mime, tamanio) {
  const resp = _exigirOk(_pedirDrive('post',
    _DRIVE_CARGA + '?uploadType=resumable&supportsAllDrives=true&fields=id', {
      json: { name: nombre, mimeType: mime, parents: [_subcarpeta(CARPETA_TEMPORAL)] },
      headers: { 'X-Upload-Content-Type': mime, 'X-Upload-Content-Length': String(tamanio) }
    }), 'iniciar la carga');
  const uri = _encabezado(resp, 'location');
  if (!uri) throw _error('Google Drive no inició la carga. Intente nuevamente.', 'DRIVE');
  return uri;
}

/** Interpreta la respuesta de una sesión reanudable: { recibido, fileId } o null si hubo error. */
function _progresoCarga(resp, total) {
  const c = resp.getResponseCode();
  if (c === 200 || c === 201) return { recibido: total, fileId: JSON.parse(resp.getContentText()).id };
  if (c === 308) {
    const m = /(\d+)\s*$/.exec(_encabezado(resp, 'range'));
    return { recibido: m ? Number(m[1]) + 1 : 0, fileId: '' };
  }
  return null;
}

function _enviarFragmento(uri, bytes, mime, desde, total) {
  const resp = _pedirDrive('put', uri, {
    bytes: bytes, tipo: mime,
    headers: { 'Content-Range': 'bytes ' + desde + '-' + (desde + bytes.length - 1) + '/' + total }
  });
  const avance = _progresoCarga(resp, total);
  if (avance) return avance;
  console.error('Fragmento rechazado (' + resp.getResponseCode() + '): ' + resp.getContentText().slice(0, 300));
  // Se pregunta a Drive cuánto recibió realmente, para reanudar desde ahí.
  const estado = _progresoCarga(_pedirDrive('put', uri, { headers: { 'Content-Range': 'bytes */' + total } }), total);
  if (!estado) throw _error('La carga se interrumpió y no puede reanudarse. Vuelva a iniciarla.', 'CARGA_PERDIDA');
  return estado;
}

function _anularCarga(carga) {
  if (carga.fileId) DriveApp.getFileById(carga.fileId).setTrashed(true);
  else _pedirDrive('delete', carga.uri);
}

/** Tamaño y SHA-256 calculados por Drive sobre los bytes que guardó. */
function _datosArchivo(fileId) {
  for (let i = 0; i < 4; i++) {
    if (i) Utilities.sleep(1000 * i);
    const d = JSON.parse(_exigirOk(_pedirDrive('get',
      _DRIVE + '/' + fileId + '?supportsAllDrives=true&fields=id,size,sha256Checksum'), 'verificar el archivo').getContentText());
    if (d.sha256Checksum) return { tamanio: Number(d.size), hash: d.sha256Checksum.toLowerCase() };
  }
  throw _error('No se pudo verificar la integridad del archivo cargado. Intente nuevamente.', 'DRIVE');
}

/** Comprueba los primeros bytes. Devuelve el motivo del rechazo o ''. */
function _revisarFirma(bytes, ext) {
  const b = function (i) { return bytes[i] & 255; };
  const ole = b(0) === 0xD0 && b(1) === 0xCF && b(2) === 0x11 && b(3) === 0xE0;
  const zip = b(0) === 0x50 && b(1) === 0x4B && b(2) === 0x03 && b(3) === 0x04;
  const tipo = TIPOS[ext];
  if (tipo.firma === 'PDF') return _contieneMarca(bytes.slice(0, 1024), '%PDF-') ? '' : 'El contenido no corresponde a un PDF.';
  if (tipo.firma === 'OLE') return ole ? '' : 'El contenido no corresponde a un archivo ' + ext.toUpperCase() + '.';
  if (ole) return 'El archivo está protegido con contraseña o es un formato antiguo renombrado. Quite la contraseña o guárdelo como ' + ext.toUpperCase() + '.';
  return zip ? '' : 'El contenido no corresponde a un archivo ' + ext.toUpperCase() + '.';
}

function _contieneMarca(bytes, marca) {
  const m = marca.split('').map(function (c) { return c.charCodeAt(0); });
  const fin = bytes.length - m.length;
  for (let i = 0; i <= fin; i++) {
    if (bytes[i] !== m[0]) continue;
    let j = 1;
    while (j < m.length && bytes[i + j] === m[j]) j++;
    if (j === m.length) return true;
  }
  return false;
}

/* ---------- Lectura ---------- */

function _leerRango(fileId, desde, total) {
  const hasta = Math.min(desde + LIMITES.FRAGMENTO_LECTURA, total) - 1;
  const resp = _exigirOk(_pedirDrive('get', _DRIVE + '/' + fileId + '?alt=media&supportsAllDrives=true',
    { headers: { Range: 'bytes=' + desde + '-' + hasta } }), 'leer el archivo');
  const bytes = resp.getContent();
  if (bytes.length !== hasta - desde + 1) throw _error('El archivo almacenado no coincide con su registro.', 'INTEGRIDAD');
  return bytes;
}

/** Convierte un .doc a PDF con Google Docs, mediante una copia temporal que siempre se elimina. */
function _convertirAPdf(fileId) {
  const copia = JSON.parse(_exigirOk(_pedirDrive('post', _DRIVE + '/' + fileId + '/copy?supportsAllDrives=true&fields=id', {
    json: { name: 'conversion', mimeType: 'application/vnd.google-apps.document', parents: [_subcarpeta(CARPETA_TEMPORAL)] }
  }), 'convertir el documento').getContentText()).id;
  try {
    return _exigirOk(_pedirDrive('get', _DRIVE + '/' + copia + '/export?mimeType=application%2Fpdf'),
      'convertir el documento').getContent();
  } finally {
    _pedirDrive('delete', _DRIVE + '/' + copia + '?supportsAllDrives=true');
  }
}

/* ---------- Búsqueda en el contenido ---------- */

/**
 * ID de los archivos cuyo texto contiene todas las palabras, según el índice de Google Drive
 * (incluye PDF escaneados con texto reconocible). Drive tarda unos minutos en indexar un archivo nuevo.
 */
function _buscarEnContenido(texto) {
  const clave = 'ft:' + _versionTabla('Documentos') + ':' + _sha256Hex(texto);
  const previo = _cacheLeer(clave);
  if (previo) return previo;
  const carpetas = [];
  const it = _carpetaRaiz().getFolders();
  while (it.hasNext()) {
    const c = it.next();
    if (c.getName() !== CARPETA_TEMPORAL) carpetas.push("'" + c.getId() + "' in parents");
  }
  const condiciones = texto.split(/\s+/).map(function (t) {
    return "fullText contains '" + t.replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";
  });
  const q = 'trashed = false and (' + carpetas.join(' or ') + ') and ' + condiciones.join(' and ');
  const ids = [];
  let pagina = '';
  for (let i = 0; i < 3; i++) {
    const r = JSON.parse(_exigirOk(_pedirDrive('get', _DRIVE + '?pageSize=1000&fields=nextPageToken,files(id)' +
      '&supportsAllDrives=true&includeItemsFromAllDrives=true&q=' + encodeURIComponent(q) +
      (pagina ? '&pageToken=' + encodeURIComponent(pagina) : '')), 'buscar en el contenido').getContentText());
    r.files.forEach(function (f) { ids.push(f.id); });
    pagina = r.nextPageToken;
    if (!pagina) break;
  }
  _cacheGuardar(clave, ids, 180);
  return ids;
}

/* ---------- Mantenimiento ---------- */

/** Envía a la papelera de Drive los restos de cargas abandonadas hace más de 24 horas. */
function limpiarTemporales() {
  const limite = Date.now() - 24 * 3600000;
  const it = DriveApp.getFolderById(_subcarpeta(CARPETA_TEMPORAL)).getFiles();
  let n = 0;
  while (it.hasNext()) {
    const f = it.next();
    if (f.getDateCreated().getTime() < limite) { f.setTrashed(true); n++; }
  }
  console.log('Temporales eliminados: ' + n);
}

/** Ejecutar una vez desde el editor: programa la limpieza diaria. */
function instalarMantenimiento() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'limpiarTemporales') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('limpiarTemporales').timeBased().everyDays(1).atHour(3).create();
}
