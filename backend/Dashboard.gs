/**
 * COORDINACIÓN — Dashboard.gs
 */

function obtenerDashboard(p, ctx) {
  const u = ctx.usuario, admin = u.Rol === ROL.ADMIN;
  const docs = _documentosVisibles(u).filter(function (d) { return d.Estado !== ESTADO.ELIMINADO; });
  const acceso = _acceso(u);
  const anio = String(_anioActual());
  const nombres = _nombresUsuarios();
  const titulos = {};
  docs.forEach(function (d) { titulos[d.ID] = d.Titulo; });
  // Un usuario que no administra sólo ve su propia actividad.
  const actividad = _ultimosRegistros(admin ? 8 : 500)
    .filter(function (r) { return admin || r.UsuarioID === u.ID; }).slice(0, 8);
  return {
    totalDocumentos: docs.length,
    documentosAnio: docs.filter(function (d) { return _diaLocal(d.FechaCarga).slice(0, 4) === anio; }).length,
    anio: Number(anio),
    areas: _leerTabla('Areas').filter(function (a) { return a.Activo && acceso.ve(a.ID); }).length,
    bytes: docs.reduce(function (s, d) { return s + d.TamanioBytes; }, 0),
    ultimos: docs.slice().sort(function (a, b) { return a.FechaCarga < b.FechaCarga ? 1 : -1; }).slice(0, 6)
      .map(function (d) { return _documentoPublico(d, u, nombres); }),
    actividad: actividad.map(function (r) {
      return { Fecha: r.Fecha, Usuario: nombres[r.Usuario] || r.Usuario, Accion: r.Accion, Titulo: titulos[r.DocumentoID] || '' };
    })
  };
}

/** Cantidades por año, área y formato (documentos activos y archivados que el usuario puede ver). */
function obtenerEstadisticas(p, ctx) {
  const docs = _documentosVisibles(ctx.usuario).filter(function (d) { return d.Estado !== ESTADO.ELIMINADO; });
  const contar = function (campo) {
    const m = {};
    docs.forEach(function (d) { m[d[campo]] = (m[d[campo]] || 0) + 1; });
    return m;
  };
  const lista = function (m) { return Object.keys(m).map(function (k) { return { etiqueta: k, valor: m[k] }; }); };
  const mayor = function (a, b) { return b.valor - a.valor || a.etiqueta.localeCompare(b.etiqueta); };
  return {
    porAnio: lista(contar('Anio')).sort(function (a, b) { return a.etiqueta - b.etiqueta; }),
    porArea: lista(contar('AreaNombre')).sort(mayor),
    porFormato: lista(contar('Extension')).sort(mayor)
  };
}
