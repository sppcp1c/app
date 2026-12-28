/**
 * COORDINACIÓN — Documentos.gs
 * Consulta, carga, edición y entrega controlada de documentos.
 */

/* ---------- Permisos y presentación ---------- */

function _documentoVisible(id, usuario) {
  const limpio = _id(id, 'El documento');
  const d = _documentosVisibles(usuario).filter(function (x) { return x.ID === limpio; })[0];
  // Mismo mensaje si no existe o si es de un área sin acceso: no se revela cuál es el caso.
  if (!d) {
    throw _error('El documento no existe o no tiene acceso a él.', 'NO_ENCONTRADO');
  }
  return d;
}

function _puedeEditar(d, usuario) {
  if (d.Estado === ESTADO.ELIMINADO) return false;
  return usuario.Rol === ROL.ADMIN ||
    (usuario.Rol === ROL.OPERADOR && d.SubidoPor === usuario.Usuario && d.Estado === ESTADO.ACTIVO);
}

function _nombresUsuarios() {
  const n = {};
  _usuariosSeguros().forEach(function (u) { n[u.Usuario] = u.Nombre; });
  return n;
}

/** Vista pública: excluye el ID de Drive, el nombre almacenado y el hash. */
function _documentoPublico(d, usuario, nombres) {
  const admin = usuario.Rol === ROL.ADMIN;
  return {
    ID: d.ID, Anio: d.Anio, FechaDocumento: d.FechaDocumento, FechaCarga: d.FechaCarga, AreaID: d.AreaID,
    AreaNombre: d.AreaNombre, Titulo: d.Titulo, DescripcionCorta: d.DescripcionCorta,
    NombreOriginal: d.NombreOriginal, Extension: d.Extension, TamanioBytes: d.TamanioBytes,
    PalabrasClave: d.PalabrasClave, SubidoPor: d.SubidoPor, SubidoPorNombre: nombres[d.SubidoPor] || d.SubidoPor,
    Estado: d.Estado, FechaModificacion: d.FechaModificacion,
    puede: {
      editar: _puedeEditar(d, usuario),
      descargar: _puedeDescargar(usuario),
      archivar: admin && d.Estado !== ESTADO.ELIMINADO,
      eliminar: admin
    }
  };
}

/* ---------- Consulta ---------- */

function listarDocumentos(p, ctx) {
  return _consultar(p, ctx, '');
}

/** Igual que listarDocumentos, más `texto` sobre metadatos y contenido de los archivos. */
function buscarDocumentos(p, ctx) {
  return _consultar(p, ctx, _texto(p.texto, 'Búsqueda', 200, false));
}

function _consultar(p, ctx, texto) {
  const admin = ctx.usuario.Rol === ROL.ADMIN;
  const f = {
    anio: p.anio ? _entero(p.anio, 'Año', 1900, 2200) : 0,
    area: p.areaId ? _id(p.areaId, 'El área') : '',
    ext: p.extension ? _opcion(p.extension, 'El formato', Object.keys(TIPOS)) : '',
    usuario: _texto(p.usuario, 'Usuario', 40, false),
    estado: _opcion(p.estado || ESTADO.ACTIVO, 'El estado',
      [ESTADO.ACTIVO, ESTADO.ARCHIVADO, 'Todos'].concat(admin ? [ESTADO.ELIMINADO] : [])),
    desde: _fecha(p.desde, 'Desde'), hasta: _fecha(p.hasta, 'Hasta')
  };
  if (f.desde && f.hasta && f.desde > f.hasta) throw _error('La fecha «Desde» es posterior a «Hasta».');
  const orden = _opcion(p.orden || 'FechaCarga', 'El orden',
    ['FechaCarga', 'Anio', 'AreaNombre', 'Titulo', 'Extension', 'TamanioBytes', 'SubidoPor']);
  const sentido = p.ascendente === true ? 1 : -1;

  const todos = _documentosVisibles(ctx.usuario);
  let lista = todos.filter(function (d) {
    if (f.estado === 'Todos' ? d.Estado === ESTADO.ELIMINADO : d.Estado !== f.estado) return false;
    if (f.anio && d.Anio !== f.anio) return false;
    if (f.area && d.AreaID !== f.area) return false;
    if (f.ext && d.Extension !== f.ext) return false;
    if (f.usuario && d.SubidoPor !== f.usuario) return false;
    if (f.desde || f.hasta) {
      const dia = _diaLocal(d.FechaCarga);
      if ((f.desde && dia < f.desde) || (f.hasta && dia > f.hasta)) return false;
    }
    return true;
  });

  let aviso = '';
  const porContenido = {};
  if (texto) {
    const terminos = _normalizar(texto).split(/\s+/).filter(String);
    const enContenido = {};
    if (texto.length >= 3) {
      try {
        _buscarEnContenido(texto).forEach(function (id) { enContenido[id] = true; });
      } catch (e) {
        console.error('Búsqueda en contenido: ' + e.message);
        aviso = 'No se pudo buscar dentro de los archivos; se muestran coincidencias en los datos del registro.';
      }
    }
    lista = lista.filter(function (d) {
      const pajar = _normalizar([d.Titulo, d.DescripcionCorta, d.NombreOriginal, d.PalabrasClave, d.AreaNombre, d.Anio].join(' '));
      if (terminos.every(function (t) { return pajar.indexOf(t) !== -1; })) return true;
      if (enContenido[d.DriveFileID]) return (porContenido[d.ID] = true);
      return false;
    });
  }

  lista.sort(function (a, b) {
    const x = a[orden], y = b[orden];
    const c = typeof x === 'number' ? x - y : String(x).localeCompare(String(y), 'es');
    return c * sentido || (a.FechaCarga < b.FechaCarga ? 1 : -1);
  });

  const nombres = _nombresUsuarios();
  const res = _paginar(lista, p);
  res.items = res.items.map(function (d) {
    const o = _documentoPublico(d, ctx.usuario, nombres);
    o.enContenido = !!porContenido[d.ID];
    return o;
  });
  res.aviso = aviso;
  res.filtros = _opcionesFiltro(todos, nombres);
  return res;
}

/** Años (desde 2024 hasta el actual, más los que existan) y usuarios con documentos. */
function _opcionesFiltro(docs, nombres) {
  const anios = {}, usuarios = {};
  for (let a = 2024; a <= _anioActual(); a++) anios[a] = true;
  docs.forEach(function (d) { anios[d.Anio] = true; usuarios[d.SubidoPor] = true; });
  return {
    anios: Object.keys(anios).map(Number).sort(function (a, b) { return b - a; }),
    usuarios: Object.keys(usuarios).sort().map(function (u) { return { Usuario: u, Nombre: nombres[u] || u }; })
  };
}

function obtenerDocumento(p, ctx) {
  return _documentoPublico(_documentoVisible(p.ID, ctx.usuario), ctx.usuario, _nombresUsuarios());
}

/* ---------- Carga ---------- */

function _metadatos(p) {
  return {
    Anio: _entero(p.Anio, 'Año', 1900, _anioActual() + 1),
    AreaID: _id(p.AreaID, 'El área'),
    Titulo: _texto(p.Titulo, 'Título', LIMITES.TITULO, true),
    DescripcionCorta: _texto(p.DescripcionCorta, 'Descripción corta', LIMITES.DESCRIPCION, true),
    PalabrasClave: _texto(p.PalabrasClave, 'Palabras clave', LIMITES.PALABRAS_CLAVE, false),
    FechaDocumento: _fecha(p.FechaDocumento, 'Fecha del documento')
  };
}

/** Sólo compara con lo que el usuario puede ver: avisar de otra área revelaría su contenido. */
function _exigirNoDuplicado(docs, hash, idPropio, usuario) {
  const acceso = _acceso(usuario);
  const d = hash && docs.filter(function (x) {
    return x.HashArchivo === hash && x.ID !== idPropio && x.Estado !== ESTADO.ELIMINADO && acceso.ve(x.AreaID);
  })[0];
  if (d) throw _error('Este archivo ya está cargado como «' + d.Titulo + '» (' + d.AreaNombre + ', ' + d.Anio + ').', 'DUPLICADO');
}

function _carga(p, ctx) {
  const id = _id(p.cargaId, 'La carga');
  const c = _cacheLeer('c:' + id);
  if (!c || c.usuarioId !== ctx.usuario.ID) throw _error('La carga venció o fue cancelada. Vuelva a iniciarla.', 'CARGA_PERDIDA');
  c.id = id;
  return c;
}

function _olvidarCarga(id) {
  CacheService.getScriptCache().remove('c:' + id);
}

/** Paso 1: valida datos y archivo, y abre la sesión de carga en Drive. */
function iniciarCarga(p, ctx) {
  const datos = _metadatos(p);
  _areaActiva(datos.AreaID);
  _exigirCargaEnArea(ctx.usuario, datos.AreaID);
  const nombre = _texto(p.nombre, 'Nombre del archivo', LIMITES.NOMBRE_ARCHIVO, true).replace(/[\\\/:*?"<>|\r\n\t]/g, '_');
  const ext = (/\.([a-z0-9]+)$/i.exec(nombre) || ['', ''])[1].toLowerCase();
  const tipo = Object.prototype.hasOwnProperty.call(TIPOS, ext) && TIPOS[ext];
  if (!tipo) throw _error('Formato no admitido. Use PDF, DOC, DOCX, XLS o XLSX.');
  const mime = _texto(p.mime, 'Tipo de archivo', 150, false).toLowerCase();
  // Algunos equipos no informan el tipo; el contenido se comprueba igual al recibirlo.
  if (mime && mime !== 'application/octet-stream' && tipo.mimes.indexOf(mime) === -1 &&
      !(ext === 'doc' && mime === 'application/vnd.ms-word')) {
    throw _error('El tipo del archivo no corresponde a su extensión.');
  }
  if (Number(p.tamanio) === 0) throw _error('El archivo está vacío.');
  const limiteMB = _configuracion().LimiteArchivoMB;
  if (Number(p.tamanio) > limiteMB * 1048576) throw _error('El archivo supera el máximo de ' + limiteMB + ' MB.');
  const tamanio = _entero(p.tamanio, 'Tamaño del archivo', 8, limiteMB * 1048576);
  const hash = _texto(p.hash, 'Hash', 64, true).toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(hash)) throw _error('El hash del archivo no es válido.');

  const docs = _documentosVisibles(ctx.usuario);
  _exigirNoDuplicado(docs, hash, '', ctx.usuario);
  if (p.confirmarSimilar !== true) {
    const similar = docs.filter(function (d) {
      return d.Estado !== ESTADO.ELIMINADO && d.TamanioBytes === tamanio && _normalizar(d.NombreOriginal) === _normalizar(nombre);
    })[0];
    if (similar) {
      throw _error('Ya existe un archivo con el mismo nombre y tamaño, aunque con otro contenido: «' + similar.Titulo + '».', 'SIMILAR');
    }
  }

  const docId = Utilities.getUuid();
  const almacenado = docId + '_' + nombre;
  const cargaId = Utilities.getUuid();
  _cacheGuardar('c:' + cargaId, {
    usuarioId: ctx.usuario.ID, docId: docId, datos: datos, nombre: nombre, almacenado: almacenado, ext: ext,
    tamanio: tamanio, hash: hash, recibido: 0, marca: false, fileId: '',
    uri: _abrirCarga(almacenado, tipo.mime, tamanio)
  }, 21600);
  return { cargaId: cargaId, recibido: 0, fragmento: tamanio <= 10485760 ? 2097152 : 5242880 };
}

/**
 * Paso 2 (se repite): recibe un fragmento en base64. Devuelve siempre cuántos bytes
 * tiene Drive, y el cliente continúa desde ahí; repetir un fragmento es inofensivo.
 */
function subirFragmento(p, ctx) {
  const c = _carga(p, ctx);
  const desde = _entero(p.desde, 'Posición', 0, c.tamanio);
  if (desde !== c.recibido) return { recibido: c.recibido, total: c.tamanio };
  if (c.recibido === c.tamanio) return { recibido: c.recibido, total: c.tamanio };
  let bytes;
  try {
    bytes = Utilities.base64Decode(String(p.base64 || ''));
  } catch (e) {
    throw _error('El fragmento recibido no es válido.');
  }
  const fin = desde + bytes.length;
  if (!bytes.length || bytes.length > LIMITES.FRAGMENTO_CARGA || fin > c.tamanio ||
      (fin < c.tamanio && bytes.length % LIMITES.MULTIPLO_CARGA)) {
    throw _error('El fragmento recibido no es válido.');
  }
  if (desde === 0) {
    const rechazo = _revisarFirma(bytes, c.ext);
    if (rechazo) {
      _anularCarga(c);
      _olvidarCarga(c.id);
      throw _error(rechazo, 'CONTENIDO');
    }
  }
  const tipo = TIPOS[c.ext];
  if (tipo.marca && !c.marca) c.marca = _contieneMarca(bytes, tipo.marca);
  const avance = _enviarFragmento(c.uri, bytes, tipo.mime, desde, c.tamanio);
  c.recibido = avance.recibido;
  c.fileId = avance.fileId;
  _cacheGuardar('c:' + c.id, c, 21600);
  return { recibido: c.recibido, total: c.tamanio };
}

/** Paso 3: verifica integridad y duplicados, y registra el documento. */
function subirDocumento(p, ctx) {
  const c = _carga(p, ctx);
  if (c.registrado) return obtenerDocumento({ ID: c.docId }, ctx); // la respuesta anterior se perdió en la red
  if (!c.fileId || c.recibido !== c.tamanio) throw _error('La carga del archivo está incompleta.', 'CARGA_INCOMPLETA');
  let doc;
  try {
    const tipo = TIPOS[c.ext];
    if (tipo.marca && !c.marca) throw _error('El contenido no corresponde a un archivo ' + c.ext.toUpperCase() + '.', 'CONTENIDO');
    const real = _datosArchivo(c.fileId);
    if (real.tamanio !== c.tamanio || real.hash !== c.hash) {
      throw _error('El archivo llegó dañado y fue descartado. Vuelva a cargarlo.', 'INTEGRIDAD');
    }
    doc = _conBloqueo(function () {
      const docs = _leerTablaDirecto('Documentos');
      const previo = docs.filter(function (d) { return d.ID === c.docId; })[0];
      if (previo) return previo; // reintento de una confirmación que ya se había completado
      _exigirCargaEnArea(ctx.usuario, c.datos.AreaID); // el permiso pudo cambiar durante la carga
      _exigirNoDuplicado(docs, real.hash, '', ctx.usuario);
      const area = _areaActiva(c.datos.AreaID);
      const ahora = new Date().toISOString();
      const nuevo = Object.assign({
        ID: c.docId, FechaCarga: ahora, AreaNombre: area.Nombre, NombreOriginal: c.nombre,
        NombreAlmacenado: c.almacenado, Extension: c.ext, MimeType: tipo.mime, TamanioBytes: c.tamanio,
        DriveFileID: c.fileId, HashArchivo: real.hash, SubidoPor: ctx.usuario.Usuario, Estado: ESTADO.ACTIVO,
        FechaModificacion: ahora
      }, c.datos);
      _moverArchivo(c.fileId, String(nuevo.Anio));
      _agregarFila('Documentos', nuevo);
      return nuevo;
    });
  } catch (e) {
    // Sólo se descarta el archivo si es inválido; ante una falla pasajera se puede reintentar.
    if (['CONTENIDO', 'INTEGRIDAD', 'DUPLICADO', 'VALIDACION', 'PERMISO'].indexOf(e.codigo) !== -1) {
      _anularCarga(c);
      _olvidarCarga(c.id);
    }
    throw e;
  }
  c.registrado = true;
  _cacheGuardar('c:' + c.id, c, 900);
  _auditarSeguro(ctx.usuario, 'CARGA', doc.ID, doc.Titulo + ' — ' + doc.NombreOriginal);
  return _documentoPublico(doc, ctx.usuario, _nombresUsuarios());
}

function cancelarCarga(p, ctx) {
  const c = _carga(p, ctx);
  if (c.registrado || _leerTablaDirecto('Documentos').some(function (d) { return d.ID === c.docId; })) {
    throw _error('El documento ya quedó registrado: la carga no puede cancelarse.');
  }
  _anularCarga(c);
  _olvidarCarga(c.id);
  return {};
}

/* ---------- Modificación ---------- */

function actualizarDocumento(p, ctx) {
  const doc = _documentoVisible(p.ID, ctx.usuario);
  if (!_puedeEditar(doc, ctx.usuario)) throw _error('No tiene permiso para modificar este documento.', 'PERMISO');
  const cambios = _metadatos(p);
  if (cambios.AreaID !== doc.AreaID) {
    cambios.AreaNombre = _areaActiva(cambios.AreaID).Nombre;
    _exigirCargaEnArea(ctx.usuario, cambios.AreaID);
  }
  const modificados = Object.keys(cambios).filter(function (k) { return cambios[k] !== doc[k] && k !== 'AreaID'; });
  if (!modificados.length) return _documentoPublico(doc, ctx.usuario, _nombresUsuarios());
  cambios.FechaModificacion = new Date().toISOString();
  const nuevo = _conBloqueo(function () {
    if (cambios.Anio !== doc.Anio) _moverArchivo(doc.DriveFileID, String(cambios.Anio));
    return _actualizarFila('Documentos', doc.ID, cambios);
  });
  _auditarSeguro(ctx.usuario, 'MODIFICACION', doc.ID, modificados.map(function (k) {
    return k + ': «' + String(doc[k]).slice(0, 80) + '» → «' + String(cambios[k]).slice(0, 80) + '»';
  }).join('; '));
  return _documentoPublico(nuevo, ctx.usuario, _nombresUsuarios());
}

/** Archiva (archivar !== false) o devuelve a Activo. También restaura desde la papelera. */
function archivarDocumento(p, ctx) {
  const doc = _documentoVisible(p.ID, ctx.usuario);
  const estado = p.archivar === false ? ESTADO.ACTIVO : ESTADO.ARCHIVADO;
  if (doc.Estado === ESTADO.ELIMINADO && estado === ESTADO.ARCHIVADO) throw _error('Restaure el documento antes de archivarlo.');
  const nuevo = _conBloqueo(function () {
    if (doc.Estado === ESTADO.ELIMINADO) {
      _exigirNoDuplicado(_leerTablaDirecto('Documentos'), doc.HashArchivo, doc.ID, ctx.usuario);
      _moverArchivo(doc.DriveFileID, String(doc.Anio));
    }
    return _actualizarFila('Documentos', doc.ID, { Estado: estado, FechaModificacion: new Date().toISOString() });
  });
  _auditarSeguro(ctx.usuario, estado === ESTADO.ARCHIVADO ? 'ARCHIVO' : 'RESTAURACION', doc.ID, doc.Titulo + ' (antes: ' + doc.Estado + ')');
  return _documentoPublico(nuevo, ctx.usuario, _nombresUsuarios());
}

/**
 * Eliminación en dos pasos: primero pasa a la papelera del sistema (recuperable). Con
 * definitivo:true, y sólo si ya estaba en la papelera, se borra el registro y el archivo
 * va a la papelera de Google Drive, que lo conserva 30 días.
 */
function eliminarDocumento(p, ctx) {
  const doc = _documentoVisible(p.ID, ctx.usuario);
  const definitivo = p.definitivo === true;
  if (definitivo !== (doc.Estado === ESTADO.ELIMINADO)) {
    throw _error(definitivo ? 'Sólo se elimina definitivamente un documento que ya está en la papelera.' : 'El documento ya está en la papelera.');
  }
  _conBloqueo(function () {
    if (definitivo) {
      DriveApp.getFileById(doc.DriveFileID).setTrashed(true);
      _borrarFila('Documentos', doc.ID);
    } else {
      _moverArchivo(doc.DriveFileID, CARPETA_PAPELERA);
      _actualizarFila('Documentos', doc.ID, { Estado: ESTADO.ELIMINADO, FechaModificacion: new Date().toISOString() });
    }
  });
  _auditarSeguro(ctx.usuario, definitivo ? 'ELIMINACION_DEFINITIVA' : 'ELIMINACION', doc.ID, doc.Titulo + ' — ' + doc.NombreOriginal);
  return {};
}

/* ---------- Entrega controlada ---------- */

function descargarDocumento(p, ctx) {
  if (!_puedeDescargar(ctx.usuario)) throw _error('No tiene autorización para descargar documentos.', 'PERMISO');
  return _entregar(p, ctx, 'DESCARGA');
}

/** Los .doc se entregan convertidos a PDF; si no es posible, vistaPrevia:false con el motivo. */
function visualizarDocumento(p, ctx) {
  return _entregar(p, ctx, 'VISUALIZACION');
}

/**
 * Entrega el archivo por fragmentos. El primero (desde = 0) se audita y habilita los
 * siguientes por 15 minutos: no hay forma de leer un documento sin dejar registro.
 */
function _entregar(p, ctx, accion) {
  const doc = _documentoVisible(p.ID, ctx.usuario);
  const total = doc.TamanioBytes;
  const desde = p.desde ? _entero(p.desde, 'Posición', 0, total - 1) : 0;
  const cache = CacheService.getScriptCache();
  const pase = ['e', accion, ctx.usuario.ID, doc.ID].join(':');
  if (desde === 0) {
    _auditar(ctx.usuario, accion, doc.ID, doc.Titulo);
    cache.put(pase, '1', 900);
  } else if (!cache.get(pase)) {
    throw _error('El acceso al documento venció. Vuelva a abrirlo.', 'PASE');
  }

  if (accion === 'VISUALIZACION' && doc.Extension === 'doc') {
    try {
      const pdf = _convertirAPdf(doc.DriveFileID);
      return { vistaPrevia: true, formato: 'pdf', convertido: true, total: pdf.length, desde: 0,
        siguiente: null, base64: Utilities.base64Encode(pdf) };
    } catch (e) {
      console.error('Conversión de ' + doc.ID + ': ' + e.message);
      return { vistaPrevia: false, motivo: 'Este archivo DOC no pudo convertirse para su visualización.' };
    }
  }

  const bytes = _leerRango(doc.DriveFileID, desde, total);
  const fin = desde + bytes.length;
  return { vistaPrevia: true, formato: doc.Extension, nombre: doc.NombreOriginal, mime: TIPOS[doc.Extension].mime,
    hash: doc.HashArchivo, total: total, desde: desde, siguiente: fin < total ? fin : null,
    base64: Utilities.base64Encode(bytes) };
}
