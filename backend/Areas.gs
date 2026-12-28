/**
 * COORDINACIÓN — Areas.gs
 */

/**
 * Áreas que el usuario alcanza. Un administrador recibe todas, para poder gestionarlas, pero
 * sin la cantidad de documentos de las que no puede ver (Documentos: null).
 */
function listarAreas(p, ctx) {
  const acceso = _acceso(ctx.usuario), admin = ctx.usuario.Rol === ROL.ADMIN;
  const cantidad = {};
  _documentosVisibles(ctx.usuario).forEach(function (d) {
    if (d.Estado !== ESTADO.ELIMINADO) cantidad[d.AreaID] = (cantidad[d.AreaID] || 0) + 1;
  });
  return {
    items: _leerTabla('Areas').filter(function (a) { return admin || acceso.ve(a.ID); }).map(function (a) {
      return { ID: a.ID, Nombre: a.Nombre, Descripcion: a.Descripcion, Activo: a.Activo, Orden: a.Orden,
        Documentos: acceso.ve(a.ID) ? cantidad[a.ID] || 0 : null, Accesible: acceso.ve(a.ID),
        PuedeCargar: acceso.carga(a.ID), Perfil: a.Perfil };
    }).sort(function (a, b) { return a.Orden - b.Orden || a.Nombre.localeCompare(b.Nombre); })
  };
}

function _datosArea(p) {
  return {
    Nombre: _texto(p.Nombre, 'Nombre', 60, true),
    Descripcion: _texto(p.Descripcion, 'Descripción', 300, false),
    Activo: p.Activo !== false
  };
}

function _exigirNombreLibre(areas, nombre, idPropio) {
  const n = _normalizar(nombre);
  if (areas.some(function (a) { return a.ID !== idPropio && _normalizar(a.Nombre) === n; })) {
    throw _error('Ya existe un área con ese nombre.', 'DUPLICADO');
  }
}

function crearArea(p, ctx) {
  const area = Object.assign({ ID: Utilities.getUuid() }, _datosArea(p));
  _conBloqueo(function () {
    const areas = _leerTablaDirecto('Areas');
    _exigirNombreLibre(areas, area.Nombre, '');
    area.Orden = p.Orden ? _entero(p.Orden, 'Orden', 1, 999)
      : areas.reduce(function (m, a) { return Math.max(m, a.Orden); }, 0) + 1;
    _agregarFila('Areas', area);
  });
  _auditarSeguro(ctx.usuario, 'AREA_CREADA', '', area.Nombre);
  return area;
}

/** Al renombrar un área se actualiza también AreaNombre en sus documentos. */
function actualizarArea(p, ctx) {
  const id = _id(p.ID, 'El área');
  const cambios = _datosArea(p);
  if (p.Orden) cambios.Orden = _entero(p.Orden, 'Orden', 1, 999);
  let anterior;
  const area = _conBloqueo(function () {
    const areas = _leerTablaDirecto('Areas');
    _exigirNombreLibre(areas, cambios.Nombre, id);
    anterior = areas.filter(function (a) { return a.ID === id; })[0];
    const nueva = _actualizarFila('Areas', id, cambios);
    if (anterior.Nombre !== nueva.Nombre) _renombrarAreaEnDocumentos(id, nueva.Nombre);
    return nueva;
  });
  _auditarSeguro(ctx.usuario, 'AREA_MODIFICADA', '', anterior.Nombre +
    (anterior.Nombre !== area.Nombre ? ' → ' + area.Nombre : '') + (area.Activo ? '' : ' (inactiva)'));
  return area;
}

function _renombrarAreaEnDocumentos(areaId, nombre) {
  const hoja = _hoja('Documentos');
  const n = hoja.getLastRow() - 1;
  if (n < 1) return;
  const enc = _encabezados(hoja);
  const ids = hoja.getRange(2, enc.indexOf('AreaID') + 1, n, 1).getValues();
  const rango = hoja.getRange(2, enc.indexOf('AreaNombre') + 1, n, 1);
  const nombres = rango.getValues();
  ids.forEach(function (f, i) { if (f[0] === areaId) nombres[i][0] = _aCelda(nombre); });
  rango.setNumberFormat('@').setValues(nombres);
  _tablaModificada('Documentos');
}

/** Sólo se elimina un área sin documentos; las demás se desactivan. */
function eliminarArea(p, ctx) {
  const id = _id(p.ID, 'El área');
  const area = _conBloqueo(function () {
    const a = _leerTablaDirecto('Areas').filter(function (x) { return x.ID === id; })[0];
    if (!a) throw _error('El área no existe.', 'NO_ENCONTRADO');
    if (_leerTablaDirecto('Documentos').some(function (d) { return d.AreaID === id; })) {
      throw _error('El área tiene documentos asociados. Puede desactivarla para que no reciba nuevos.');
    }
    if (a.Perfil) throw _error('El área «' + a.Nombre + '» define permisos del sistema y no puede eliminarse.');
    if (_leerTablaDirecto('Usuarios').some(function (u) { return u.AreaID === id; })) {
      throw _error('El área tiene usuarios asignados. Asígneles otra antes de eliminarla.');
    }
    _borrarFila('Areas', id);
    return a;
  });
  _auditarSeguro(ctx.usuario, 'AREA_ELIMINADA', '', area.Nombre);
  return {};
}

function _areaActiva(id) {
  const area = _leerTabla('Areas').filter(function (a) { return a.ID === id; })[0];
  if (!area) throw _error('El área seleccionada no existe.');
  if (!area.Activo) throw _error('El área «' + area.Nombre + '» está desactivada.');
  return area;
}
