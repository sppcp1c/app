/**
 * COORDINACIÓN — Database.gs
 * Acceso a Google Sheets. Ningún otro archivo lee ni escribe hojas directamente.
 *
 * - Las columnas se ubican por encabezado, no por posición: se pueden reordenar o agregar.
 * - Las celdas se guardan como texto (formato "@") para que Sheets no convierta un título
 *   como "1/2" en fecha, y los textos que empiezan con = + - @ ' llevan un carácter
 *   invisible delante para que nunca se interpreten como fórmula.
 */

const _PROTECTOR = '\u200B';

function _planilla() {
  const id = _propObligatoria('SPREADSHEET_ID');
  try {
    return SpreadsheetApp.openById(id);
  } catch (e) {
    throw _error('No se pudo abrir la planilla configurada en SPREADSHEET_ID.', 'CONFIG');
  }
}

function _hoja(nombre) {
  const hoja = _planilla().getSheetByName(nombre);
  if (!hoja) throw _error('Falta la pestaña ' + nombre + '. Ejecute _setup() en Apps Script.', 'CONFIG');
  return hoja;
}

function _encabezados(hoja) {
  const n = hoja.getLastColumn();
  return n ? hoja.getRange(1, 1, 1, n).getValues()[0].map(function (h) { return String(h).trim(); }) : [];
}

function _aCelda(valor) {
  if (valor === undefined || valor === null) return '';
  if (valor === true) return 'SI';
  if (valor === false) return 'NO';
  const t = String(valor);
  return /^[=+\-@']/.test(t) ? _PROTECTOR + t : t;
}

function _deCelda(columna, valor) {
  if (COLUMNAS_BOOLEANAS.indexOf(columna) !== -1) {
    return valor === true || /^(si|sí|true|verdadero|1)$/i.test(String(valor).trim());
  }
  if (valor instanceof Date) valor = valor.toISOString();
  if (COLUMNAS_NUMERICAS.indexOf(columna) !== -1) return Number(valor) || 0;
  const t = String(valor);
  return t.charAt(0) === _PROTECTOR ? t.slice(1) : t;
}

function _filaAObjeto(encabezados, fila) {
  const o = {};
  encabezados.forEach(function (h, i) { if (h) o[h] = _deCelda(h, fila[i]); });
  return o;
}

/** Lectura directa, sin caché. Omite las filas sin ID. */
function _leerTablaDirecto(nombre) {
  const datos = _hoja(nombre).getDataRange().getValues();
  const enc = (datos.shift() || []).map(function (h) { return String(h).trim(); });
  return datos.map(function (f) { return _filaAObjeto(enc, f); }).filter(function (o) { return o.ID; });
}

/**
 * Lectura con caché de 5 minutos. La clave incluye una versión que cambia con cada
 * escritura, así que un cambio hecho por el sistema se ve de inmediato; uno hecho a mano
 * en la planilla puede tardar hasta 5 minutos. No usar con Usuarios (contiene hashes).
 */
function _leerTabla(nombre) {
  const clave = 't:' + nombre + ':' + _versionTabla(nombre);
  let filas = _cacheLeer(clave);
  if (!filas) {
    filas = _leerTablaDirecto(nombre);
    _cacheGuardar(clave, filas, 300);
  }
  return filas;
}

function _versionTabla(nombre) {
  const cache = CacheService.getScriptCache();
  let v = cache.get('v:' + nombre);
  if (!v) {
    v = Utilities.getUuid();
    cache.put('v:' + nombre, v, 21600);
  }
  return v;
}

function _tablaModificada(nombre) {
  SpreadsheetApp.flush();
  CacheService.getScriptCache().put('v:' + nombre, Utilities.getUuid(), 21600);
}

/** Ejecuta una escritura en exclusión mutua. No anidar. */
function _conBloqueo(fn) {
  const bloqueo = LockService.getScriptLock();
  if (!bloqueo.tryLock(20000)) throw _error('El sistema está ocupado. Intente nuevamente en unos segundos.', 'OCUPADO');
  try {
    return fn();
  } finally {
    bloqueo.releaseLock();
  }
}

/** Agrega un registro. Debe llamarse dentro de _conBloqueo. */
function _agregarFila(nombre, objeto) {
  const hoja = _hoja(nombre);
  const enc = _encabezados(hoja);
  const fila = hoja.getLastRow() + 1;
  if (fila > hoja.getMaxRows()) hoja.insertRowsAfter(hoja.getMaxRows(), 200);
  hoja.getRange(fila, 1, 1, enc.length).setNumberFormat('@')
    .setValues([enc.map(function (h) { return _aCelda(objeto[h]); })]);
  _tablaModificada(nombre);
}

/** Número de fila de un ID (0 si no existe). */
function _numeroFila(hoja, enc, id) {
  const ultima = hoja.getLastRow();
  if (ultima < 2) return 0;
  const ids = hoja.getRange(2, enc.indexOf('ID') + 1, ultima - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) if (String(ids[i][0]) === id) return i + 2;
  return 0;
}

/** Modifica sólo los campos indicados. Debe llamarse dentro de _conBloqueo. */
function _actualizarFila(nombre, id, cambios) {
  const hoja = _hoja(nombre);
  const enc = _encabezados(hoja);
  const n = _numeroFila(hoja, enc, id);
  if (!n) throw _error('El registro ya no existe.', 'NO_ENCONTRADO');
  const rango = hoja.getRange(n, 1, 1, enc.length);
  const actual = _filaAObjeto(enc, rango.getValues()[0]);
  const nuevo = Object.assign(actual, cambios);
  rango.setNumberFormat('@').setValues([enc.map(function (h) { return _aCelda(nuevo[h]); })]);
  _tablaModificada(nombre);
  return nuevo;
}

function _borrarFila(nombre, id) {
  const hoja = _hoja(nombre);
  const n = _numeroFila(hoja, _encabezados(hoja), id);
  if (n) hoja.deleteRow(n);
  _tablaModificada(nombre);
}

/* ---------- Instalación y migración ---------- */

/**
 * Prepara el sistema. Se puede ejecutar las veces que haga falta: crea lo que falta y
 * nunca modifica ni borra registros existentes. También es la función de migración: después de
 * agregar columnas a SCHEMAS, volver a ejecutarla.
 */
function _setup() {
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('SPREADSHEET_ID')) {
    const nueva = SpreadsheetApp.create('repo');
    props.setProperty('SPREADSHEET_ID', nueva.getId());
    console.log('Planilla repo creada: ' + nueva.getUrl());
  }
  if (!props.getProperty('DRIVE_FOLDER_ID')) {
    const carpeta = DriveApp.createFolder('COORDINACIÓN — Documentos (privado)');
    props.setProperty('DRIVE_FOLDER_ID', carpeta.getId());
    console.log('Carpeta privada creada: ' + carpeta.getUrl());
  }
  if (!props.getProperty('APP_PEPPER')) {
    props.setProperty('APP_PEPPER', _sha256Hex(Utilities.getUuid() + Utilities.getUuid()));
  }
  _verificarCarpetaPrivada();

  _conBloqueo(function () {
    const planilla = _planilla();
    Object.keys(SCHEMAS).forEach(function (nombre) { _migrarHoja(planilla, nombre); });
    SpreadsheetApp.flush();

    if (!_leerTablaDirecto('Configuracion').length) {
      _agregarFila('Configuracion', {
        ID: Utilities.getUuid(), NombreSistema: 'COORDINACIÓN', Version: APP_VERSION, LogoURL: '',
        ColorPrincipal: '#1e293b', ColorSecundario: '#475569',
        LimiteArchivoMB: LIMITES.ARCHIVO_MB_DEFECTO, ConfiguracionGeneral: '{}'
      });
    }
    if (!_leerTablaDirecto('Areas').length) {
      AREAS_INICIALES.forEach(function (n, i) {
        _agregarFila('Areas', { ID: Utilities.getUuid(), Nombre: n, Descripcion: '', Activo: true, Orden: i + 1 });
      });
    }
    _asignarPerfiles();
    if (!_leerTablaDirecto('Usuarios').length) {
      const clave = _claveAleatoria();
      _agregarFila('Usuarios', _nuevoUsuario('Administrador', 'admin', clave, ROL.ADMIN, true, _idAreaCoordinacion()));
      console.log('ADMINISTRADOR INICIAL — usuario: admin — contraseña: ' + clave +
        ' — Cámbiela al ingresar: este registro queda guardado en Apps Script.');
    }
  });
  Object.keys(SCHEMAS).forEach(_tablaModificada);
  console.log('Instalación verificada. Versión ' + APP_VERSION);
}

/** Crea la pestaña si falta y agrega al final los encabezados que falten. */
function _migrarHoja(planilla, nombre) {
  let hoja = planilla.getSheetByName(nombre);
  if (!hoja) hoja = planilla.insertSheet(nombre);
  const actuales = _encabezados(hoja);
  if (!actuales.join('') && hoja.getLastRow() > 0) {
    throw _error('La pestaña ' + nombre + ' tiene datos sin encabezados en la fila 1. Corríjala antes de continuar.', 'CONFIG');
  }
  const faltan = SCHEMAS[nombre].filter(function (h) { return actuales.indexOf(h) === -1; });
  if (!faltan.length) return;
  const desde = actuales.length + 1;
  const sobran = desde + faltan.length - 1 - hoja.getMaxColumns();
  if (sobran > 0) hoja.insertColumnsAfter(hoja.getMaxColumns(), sobran);
  hoja.getRange(1, desde, 1, faltan.length).setValues([faltan]).setFontWeight('bold');
  hoja.setFrozenRows(1);
  console.log(nombre + ': se agregaron las columnas ' + faltan.join(', '));
}
