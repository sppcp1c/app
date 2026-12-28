/**
 * COORDINACIÓN — Auditoria.gs
 */

/** Registra una acción; si falla, lanza el error. Se usa antes de entregar un documento. */
function _auditar(usuario, accion, documentoId, detalle) {
  _conBloqueo(function () {
    _agregarFila('Auditoria', {
      ID: Utilities.getUuid(), Fecha: new Date().toISOString(),
      UsuarioID: usuario ? usuario.ID : '', Usuario: usuario ? usuario.Usuario : '',
      Accion: accion, DocumentoID: documentoId || '', Detalle: String(detalle || '').slice(0, 1000)
    });
  });
}

/** Para operaciones ya realizadas: un fallo de auditoría no debe informarlas como fallidas. */
function _auditarSeguro(usuario, accion, documentoId, detalle) {
  try {
    _auditar(usuario, accion, documentoId, detalle);
  } catch (e) {
    console.error('AUDITORÍA NO REGISTRADA: ' + JSON.stringify([usuario && usuario.Usuario, accion, documentoId, detalle, e.message]));
  }
}

/** Últimos `cantidad` registros, del más nuevo al más viejo, leyendo sólo el final de la hoja. */
function _ultimosRegistros(cantidad) {
  const hoja = _hoja('Auditoria');
  const ultima = hoja.getLastRow();
  if (ultima < 2) return [];
  const enc = _encabezados(hoja);
  const n = Math.min(cantidad, ultima - 1);
  return hoja.getRange(ultima - n + 1, 1, n, enc.length).getValues()
    .map(function (f) { return _filaAObjeto(enc, f); }).filter(function (r) { return r.ID; }).reverse();
}

/** Sólo administradores. Alcanza los últimos LIMITES.AUDITORIA_FILTRABLE registros. */
function listarAuditoria(p, ctx) {
  const accion = _texto(p.accion, 'Acción', 60, false);
  const usuario = _normalizar(_texto(p.usuario, 'Usuario', 60, false));
  const desde = _fecha(p.desde, 'Desde'), hasta = _fecha(p.hasta, 'Hasta');
  const registros = _ultimosRegistros(LIMITES.AUDITORIA_FILTRABLE);
  const acciones = {};
  registros.forEach(function (r) { acciones[r.Accion] = true; });
  const lista = registros.filter(function (r) {
    if (accion && r.Accion !== accion) return false;
    if (usuario && _normalizar(r.Usuario).indexOf(usuario) === -1) return false;
    if (desde || hasta) {
      const dia = _diaLocal(r.Fecha);
      if ((desde && dia < desde) || (hasta && dia > hasta)) return false;
    }
    return true;
  });
  const res = _paginar(lista, p);
  const titulos = {};
  if (res.items.some(function (r) { return r.DocumentoID; })) {
    _documentosVisibles(ctx.usuario).forEach(function (d) { titulos[d.ID] = d.Titulo; });
  }
  // El detalle incluye títulos: se reserva si el documento es de un área sin acceso (o ya no existe).
  const todo = _acceso(ctx.usuario).todo;
  res.items.forEach(function (r) {
    r.DocumentoTitulo = titulos[r.DocumentoID] || '';
    if (r.DocumentoID && !todo && !(r.DocumentoID in titulos)) r.Detalle = 'Reservado: documento sin acceso para su área.';
  });
  res.acciones = Object.keys(acciones).sort();
  return res;
}

/**
 * Eventos que sólo el navegador conoce. La lista es cerrada para que nadie pueda
 * fabricar desde el cliente registros de cargas, descargas o eliminaciones.
 */
function registrarAccion(p, ctx) {
  const accion = _opcion(p.accion, 'La acción', ['VISTA_PREVIA_FALLIDA']);
  const doc = _documentoVisible(p.documentoId, ctx.usuario);
  _auditar(ctx.usuario, accion, doc.ID, _texto(p.detalle, 'Detalle', 300, false));
  return {};
}
