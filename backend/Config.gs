/**
 * COORDINACIÓN — Config.gs
 * Constantes, esquema de la base de datos y configuración.
 *
 * Script Properties utilizadas (Configuración del proyecto > Propiedades del script):
 *   SPREADSHEET_ID   ID de la planilla `repo`. Si falta, _setup() la crea y lo guarda.
 *   DRIVE_FOLDER_ID  ID de la carpeta privada de documentos. Si falta, _setup() la crea.
 *   APP_PEPPER       Secreto de contraseñas. Lo genera _setup(). NO cambiarlo ni borrarlo:
 *                    todas las contraseñas dejarían de funcionar.
 *   SESSION_TTL_MIN  (opcional) minutos de inactividad antes de cerrar sesión. Por defecto 60.
 */

const APP_VERSION = '1.0.0';

/** Encabezados de cada pestaña. Para agregar una columna: sumarla al final y ejecutar _setup(). */
const SCHEMAS = {
  Usuarios: ['ID', 'Nombre', 'Usuario', 'PasswordHash', 'Salt', 'Rol', 'Activo', 'FechaAlta',
    'UltimoAcceso', 'PuedeDescargar', 'AreaID'],
  Documentos: ['ID', 'Anio', 'FechaDocumento', 'FechaCarga', 'AreaID', 'AreaNombre', 'Titulo',
    'DescripcionCorta', 'NombreOriginal', 'NombreAlmacenado', 'Extension', 'MimeType',
    'TamanioBytes', 'DriveFileID', 'HashArchivo', 'PalabrasClave', 'SubidoPor', 'Estado',
    'FechaModificacion'],
  Areas: ['ID', 'Nombre', 'Descripcion', 'Activo', 'Orden', 'Perfil', 'AreasOcultas'],
  Configuracion: ['ID', 'NombreSistema', 'Version', 'LogoURL', 'ColorPrincipal',
    'ColorSecundario', 'LimiteArchivoMB', 'ConfiguracionGeneral'],
  Auditoria: ['ID', 'Fecha', 'UsuarioID', 'Usuario', 'Accion', 'DocumentoID', 'Detalle']
};

/** Columnas que no son texto: se convierten al leer. */
const COLUMNAS_NUMERICAS = ['Anio', 'TamanioBytes', 'Orden', 'LimiteArchivoMB'];
const COLUMNAS_BOOLEANAS = ['Activo', 'PuedeDescargar'];

const AREAS_INICIALES = ['Médica', 'Psicológica', 'Tratamiento', 'Criminológica', 'Educación',
  'Coordinación', 'Trabajo', 'Consejo', 'Legal', 'Seguridad', 'Otras'];

const ROL = { ADMIN: 'ADMINISTRADOR', OPERADOR: 'OPERADOR', CONSULTA: 'CONSULTA', MAESTRO: 'ADMINMAESTRO' };
const ESTADO = { ACTIVO: 'Activo', ARCHIVADO: 'Archivado', ELIMINADO: 'Eliminado' };

/**
 * Formatos admitidos. `mimes` son los valores que puede informar el navegador;
 * `firma` y `marca` se comprueban sobre los bytes reales del archivo.
 */
const TIPOS = {
  pdf: { mime: 'application/pdf', mimes: ['application/pdf'], firma: 'PDF' },
  doc: { mime: 'application/msword', mimes: ['application/msword'], firma: 'OLE' },
  xls: {
    mime: 'application/vnd.ms-excel',
    mimes: ['application/vnd.ms-excel', 'application/msexcel', 'application/x-msexcel'],
    firma: 'OLE'
  },
  docx: {
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    mimes: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
    firma: 'ZIP', marca: 'word/'
  },
  xlsx: {
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    mimes: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
    firma: 'ZIP', marca: 'xl/'
  }
};

const LIMITES = {
  ARCHIVO_MB_DEFECTO: 50,
  ARCHIVO_MB_MAXIMO: 500,
  /** Bytes por fragmento de lectura y máximo por fragmento de carga. Múltiplos de 256 KiB (lo exige Drive). */
  FRAGMENTO_LECTURA: 6 * 1024 * 1024,
  FRAGMENTO_CARGA: 8 * 1024 * 1024,
  MULTIPLO_CARGA: 256 * 1024,
  TITULO: 200,
  DESCRIPCION: 500,
  PALABRAS_CLAVE: 300,
  NOMBRE_ARCHIVO: 200,
  PAGINA_MAXIMA: 100,
  AUDITORIA_FILTRABLE: 20000
};

const SESION = { ABSOLUTA_HORAS: 10, INTENTOS_MAXIMOS: 5, BLOQUEO_SEGUNDOS: 900 };
const PBKDF2_ITERACIONES = 210000;
const PASSWORD_MINIMO = 10;

function _prop(nombre) {
  return PropertiesService.getScriptProperties().getProperty(nombre) || '';
}

function _propObligatoria(nombre) {
  const valor = _prop(nombre);
  if (!valor) {
    throw _error('El sistema no está configurado (falta ' + nombre + '). Ejecute _setup() en Apps Script.', 'CONFIG');
  }
  return valor;
}

/** Fila única de configuración, con valores por defecto. */
function _configuracion() {
  const c = _leerTabla('Configuracion')[0] || {};
  return {
    ID: c.ID || '',
    NombreSistema: c.NombreSistema || 'COORDINACIÓN',
    Version: APP_VERSION,
    LogoURL: c.LogoURL || '',
    ColorPrincipal: c.ColorPrincipal || '#1e293b',
    ColorSecundario: c.ColorSecundario || '#475569',
    LimiteArchivoMB: Math.min(c.LimiteArchivoMB || LIMITES.ARCHIVO_MB_DEFECTO, LIMITES.ARCHIVO_MB_MAXIMO)
  };
}

/** Público: lo que la pantalla de ingreso necesita antes de autenticar. */
function configuracionPublica() {
  const c = _configuracion();
  return { NombreSistema: c.NombreSistema, LogoURL: c.LogoURL, ColorPrincipal: c.ColorPrincipal,
    ColorSecundario: c.ColorSecundario, Version: c.Version };
}

function obtenerConfiguracion() {
  const c = _configuracion();
  delete c.ID;
  c.LimiteMaximoMB = LIMITES.ARCHIVO_MB_MAXIMO;
  return c;
}

function actualizarConfiguracion(p, ctx) {
  const color = function (valor, campo) {
    const v = _texto(valor, campo, 7, true);
    if (!/^#[0-9a-f]{6}$/i.test(v)) throw _error(campo + ' debe tener el formato #RRGGBB.');
    return v.toLowerCase();
  };
  const logo = _texto(p.LogoURL, 'URL del logo', 500, false);
  if (logo && !/^https:\/\/[^\s"'<>]+$/i.test(logo) && !/^assets\/img\/[\w.\-]+$/.test(logo)) {
    throw _error('El logo debe ser una dirección https:// o una ruta assets/img/…');
  }
  const cambios = {
    NombreSistema: _texto(p.NombreSistema, 'Nombre del sistema', 60, true),
    Version: APP_VERSION,
    LogoURL: logo,
    ColorPrincipal: color(p.ColorPrincipal, 'Color principal'),
    ColorSecundario: color(p.ColorSecundario, 'Color secundario'),
    LimiteArchivoMB: _entero(p.LimiteArchivoMB, 'Límite por archivo', 1, LIMITES.ARCHIVO_MB_MAXIMO)
  };
  _conBloqueo(function () {
    const actual = _leerTablaDirecto('Configuracion')[0];
    if (actual) _actualizarFila('Configuracion', actual.ID, cambios);
    else _agregarFila('Configuracion', Object.assign({ ID: Utilities.getUuid(), ConfiguracionGeneral: '{}' }, cambios));
  });
  _auditarSeguro(ctx.usuario, 'CONFIGURACION', '', 'Configuración actualizada');
  return obtenerConfiguracion();
}
