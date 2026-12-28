/**
 * COORDINACIÓN — Accesos.gs
 * Qué áreas alcanza cada usuario. Es la única fuente de esta regla: consulta, visor, descarga,
 * búsqueda, estadísticas y auditoría la usan.
 *
 *   ADMINMAESTRO (rol) ............... ve todas las áreas; no puede hacer nada más.
 *   Área con Perfil COORDINACION ..... ve todas y decide qué áreas ocultar a las de Perfil TOTAL.
 *   Áreas con Perfil TOTAL ........... ven todas, menos las que Coordinación les oculte
 *                                      (Criminológica y Consejo).
 *   Demás áreas ...................... sólo ven la propia.
 *   Usuario sin área ................. no ve ningún documento.
 *
 * El Perfil es una columna de Areas: renombrar un área no cambia sus permisos.
 * El rol ADMINISTRADOR no amplía la visibilidad: también depende de su área.
 */

const PERFIL = { COORDINACION: 'COORDINACION', TOTAL: 'TOTAL' };
const PERFILES_INICIALES = { coordinacion: PERFIL.COORDINACION, criminologica: PERFIL.TOTAL, consejo: PERFIL.TOTAL };

function _listaIds(texto) {
  return String(texto || '').split(';').filter(String);
}

function _areaDeUsuario(usuario) {
  return (usuario.AreaID && _leerTabla('Areas').filter(function (a) { return a.ID === usuario.AreaID; })[0]) || null;
}

/** { todo, ve(areaId), carga(areaId) } para un usuario. */
function _acceso(usuario) {
  const area = _areaDeUsuario(usuario);
  const perfil = area ? area.Perfil : '';
  const coordinacion = perfil === PERFIL.COORDINACION;
  const ocultas = {};
  if (perfil === PERFIL.TOTAL) _listaIds(area.AreasOcultas).forEach(function (id) { if (id !== area.ID) ocultas[id] = true; });
  const total = usuario.Rol === ROL.MAESTRO || coordinacion;
  const ve = function (id) {
    if (total) return true;
    if (!area) return false;
    return id === area.ID || (perfil === PERFIL.TOTAL && !ocultas[id]);
  };
  const escribe = usuario.Rol === ROL.ADMIN || usuario.Rol === ROL.OPERADOR;
  return {
    todo: total || (perfil === PERFIL.TOTAL && !Object.keys(ocultas).length),
    ve: ve,
    // Ver un área ajena no autoriza a cargar en ella; sí a Coordinación y a los administradores.
    carga: function (id) {
      return escribe && ve(id) && (coordinacion || usuario.Rol === ROL.ADMIN || (!!area && id === area.ID));
    }
  };
}

function _exigirCargaEnArea(usuario, areaId) {
  if (!_acceso(usuario).carga(areaId)) throw _error('No tiene permiso para cargar documentos en esa área.', 'PERMISO');
}

/** Documentos que el usuario puede ver. Los eliminados, sólo para administradores. */
function _documentosVisibles(usuario) {
  const acceso = _acceso(usuario);
  return _leerTabla('Documentos').filter(function (d) {
    return acceso.ve(d.AreaID) && (d.Estado !== ESTADO.ELIMINADO || usuario.Rol === ROL.ADMIN);
  });
}

/* ---------- Restricciones que administra Coordinación ---------- */

function _puedeRestringir(usuario) {
  const area = _areaDeUsuario(usuario);
  return !!area && area.Perfil === PERFIL.COORDINACION && (usuario.Rol === ROL.ADMIN || usuario.Rol === ROL.OPERADOR);
}

function _exigirCoordinacion(usuario) {
  if (!_puedeRestringir(usuario)) throw _error('Sólo Coordinación puede administrar estas restricciones.', 'PERMISO');
}

function obtenerAccesos(p, ctx) {
  _exigirCoordinacion(ctx.usuario);
  const areas = _leerTabla('Areas').slice().sort(function (a, b) { return a.Orden - b.Orden; });
  return {
    areas: areas.map(function (a) { return { ID: a.ID, Nombre: a.Nombre }; }),
    restringibles: areas.filter(function (a) { return a.Perfil === PERFIL.TOTAL; }).map(function (a) {
      return { ID: a.ID, Nombre: a.Nombre, Ocultas: _listaIds(a.AreasOcultas) };
    })
  };
}

/** Reemplaza la lista de áreas ocultas para Criminológica o Consejo. Rige de inmediato. */
function actualizarAccesos(p, ctx) {
  _exigirCoordinacion(ctx.usuario);
  const id = _id(p.AreaID, 'El área');
  if (!Array.isArray(p.Ocultas) || p.Ocultas.length > 1000) throw _error('La lista de áreas no es válida.');
  const pedidas = p.Ocultas.map(function (x) { return _id(x, 'El área'); });
  let nombres, destino;
  _conBloqueo(function () {
    const areas = _leerTablaDirecto('Areas');
    destino = areas.filter(function (a) { return a.ID === id; })[0];
    if (!destino || destino.Perfil !== PERFIL.TOTAL) throw _error('Esa área no admite restricciones: sólo ve sus propios documentos.');
    if (pedidas.indexOf(id) !== -1) throw _error('No se puede ocultar a un área sus propios documentos.');
    const ocultas = areas.filter(function (a) { return pedidas.indexOf(a.ID) !== -1; });
    nombres = ocultas.map(function (a) { return a.Nombre; });
    _actualizarFila('Areas', id, { AreasOcultas: ocultas.map(function (a) { return a.ID; }).join(';') });
  });
  _auditarSeguro(ctx.usuario, 'RESTRICCION', '', destino.Nombre + ' — áreas ocultas: ' + (nombres.join(', ') || 'ninguna'));
  return obtenerAccesos(p, ctx);
}

/** Lo ejecuta _setup(), dentro del bloqueo: asigna los perfiles la primera vez. */
function _asignarPerfiles() {
  const areas = _leerTablaDirecto('Areas');
  if (areas.some(function (a) { return a.Perfil; })) return;
  areas.forEach(function (a) {
    const perfil = PERFILES_INICIALES[_normalizar(a.Nombre)];
    if (perfil) _actualizarFila('Areas', a.ID, { Perfil: perfil });
  });
}

function _idAreaCoordinacion() {
  const a = _leerTablaDirecto('Areas').filter(function (x) { return x.Perfil === PERFIL.COORDINACION; })[0];
  return a ? a.ID : '';
}
