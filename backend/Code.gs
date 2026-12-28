/**
 * COORDINACIÓN — Code.gs
 * Puntos de entrada y enrutador.
 *
 * Toda operación entra por doPost como { accion, token, datos } y responde
 * { ok:true, data, mensaje } o { ok:false, error, codigo }.
 */

/** Roles admitidos por ruta. `publica` no requiere sesión; sin `roles`, cualquier usuario activo. */
function _rutas() {
  const A = [ROL.ADMIN], AO = [ROL.ADMIN, ROL.OPERADOR];
  return {
    // Autenticación
    configuracionPublica: { fn: configuracionPublica, publica: true },
    loginAdmin: { fn: loginAdmin, publica: true },
    logout: { fn: logout },
    verificarSesion: { fn: verificarSesion },
    cambiarPassword: { fn: cambiarPassword, mensaje: 'Contraseña actualizada.' },
    // Documentos
    listarDocumentos: { fn: listarDocumentos },
    buscarDocumentos: { fn: buscarDocumentos },
    obtenerDocumento: { fn: obtenerDocumento },
    visualizarDocumento: { fn: visualizarDocumento },
    descargarDocumento: { fn: descargarDocumento },
    iniciarCarga: { fn: iniciarCarga, roles: AO },
    subirFragmento: { fn: subirFragmento, roles: AO },
    cancelarCarga: { fn: cancelarCarga, roles: AO, mensaje: 'Carga cancelada.' },
    subirDocumento: { fn: subirDocumento, roles: AO, mensaje: 'Documento cargado.' },
    actualizarDocumento: { fn: actualizarDocumento, roles: AO, mensaje: 'Cambios guardados.' },
    archivarDocumento: { fn: archivarDocumento, roles: A, mensaje: 'Estado actualizado.' },
    eliminarDocumento: { fn: eliminarDocumento, roles: A, mensaje: 'Documento eliminado.' },
    // Áreas
    listarAreas: { fn: listarAreas },
    crearArea: { fn: crearArea, roles: A, mensaje: 'Área creada.' },
    actualizarArea: { fn: actualizarArea, roles: A, mensaje: 'Área actualizada.' },
    eliminarArea: { fn: eliminarArea, roles: A, mensaje: 'Área eliminada.' },
    // Restricciones por área (sólo Coordinación; lo exige cada función)
    obtenerAccesos: { fn: obtenerAccesos, roles: AO },
    actualizarAccesos: { fn: actualizarAccesos, roles: AO, mensaje: 'Restricciones guardadas.' },
    // Usuarios
    listarUsuarios: { fn: listarUsuarios, roles: A },
    crearUsuario: { fn: crearUsuario, roles: A, mensaje: 'Usuario creado.' },
    actualizarUsuario: { fn: actualizarUsuario, roles: A, mensaje: 'Usuario actualizado.' },
    cambiarEstadoUsuario: { fn: cambiarEstadoUsuario, roles: A, mensaje: 'Estado actualizado.' },
    // Dashboard
    obtenerDashboard: { fn: obtenerDashboard },
    obtenerEstadisticas: { fn: obtenerEstadisticas },
    // Auditoría y configuración
    listarAuditoria: { fn: listarAuditoria, roles: A },
    registrarAccion: { fn: registrarAccion },
    obtenerConfiguracion: { fn: obtenerConfiguracion, roles: A },
    actualizarConfiguracion: { fn: actualizarConfiguracion, roles: A, mensaje: 'Configuración guardada.' }
  };
}

/** Comprobación de que la implementación responde. No entrega datos: un token no debe viajar en una URL. */
function doGet() {
  return _responder(function () { return { data: configuracionPublica(), mensaje: 'Servicio en línea.' }; });
}

function doPost(e) {
  return _responder(function () {
    let cuerpo;
    try {
      cuerpo = JSON.parse(e.postData.contents);
    } catch (x) {
      throw _error('La solicitud no es válida.');
    }
    const accion = String((cuerpo && cuerpo.accion) || '');
    const rutas = _rutas();
    if (!Object.prototype.hasOwnProperty.call(rutas, accion)) throw _error('La acción solicitada no existe.', 'RUTA');
    const ruta = rutas[accion];
    const datos = cuerpo.datos && typeof cuerpo.datos === 'object' ? cuerpo.datos : {};
    const ctx = {};
    if (!ruta.publica) {
      ctx.token = cuerpo.token;
      ctx.usuario = _autenticar(cuerpo.token);
      if (ruta.roles && ruta.roles.indexOf(ctx.usuario.Rol) === -1) {
        throw _error('No tiene permiso para realizar esta operación.', 'PERMISO');
      }
    }
    return { data: ruta.fn(datos, ctx), mensaje: ruta.mensaje || '' };
  });
}

function _responder(fn) {
  try {
    const r = fn();
    return _json({ ok: true, data: r.data, mensaje: r.mensaje });
  } catch (e) {
    if (e && e.previsto) return _json({ ok: false, error: e.message, codigo: e.codigo });
    const ref = Utilities.getUuid().slice(0, 8);
    console.error('[' + ref + '] ' + (e && e.stack ? e.stack : e));
    return _json({ ok: false, error: 'Ocurrió un error interno. Referencia: ' + ref, codigo: 'INTERNO' });
  }
}
