/**
 * COORDINACIÓN — Usuarios.gs
 * Administración de usuarios (sólo ADMINISTRADOR; lo exige la tabla RUTAS de Code.gs).
 */

function _nuevoUsuario(nombre, usuario, clave, rol, puedeDescargar, areaId) {
  const sal = _nuevaSal();
  return {
    ID: Utilities.getUuid(), Nombre: nombre, Usuario: usuario, PasswordHash: _hashPassword(clave, sal),
    Salt: sal, Rol: rol, Activo: true, FechaAlta: new Date().toISOString(), UltimoAcceso: '',
    PuedeDescargar: puedeDescargar, AreaID: areaId || ''
  };
}

function _usuarioPublico(u) {
  return { ID: u.ID, Nombre: u.Nombre, Usuario: u.Usuario, Rol: u.Rol, Activo: u.Activo,
    FechaAlta: u.FechaAlta, UltimoAcceso: u.UltimoAcceso, PuedeDescargar: _puedeDescargar(u),
    AreaID: u.AreaID || '' };
}

function _roles() {
  return [ROL.ADMIN, ROL.OPERADOR, ROL.CONSULTA, ROL.MAESTRO];
}

/** Todos los roles requieren un área, salvo ADMINMAESTRO, que no pertenece a ninguna. */
function _areaParaRol(p, rol) {
  if (rol === ROL.MAESTRO) return '';
  if (!p.AreaID) throw _error('Seleccione el área del usuario.');
  const id = _id(p.AreaID, 'El área');
  if (!_leerTabla('Areas').some(function (a) { return a.ID === id; })) throw _error('El área seleccionada no existe.');
  return id;
}

function _descargaParaRol(p, rol) {
  return rol === ROL.ADMIN || rol === ROL.OPERADOR || (rol === ROL.CONSULTA && p.PuedeDescargar === true);
}

function _nombreArea(id) {
  const a = _leerTabla('Areas').filter(function (x) { return x.ID === id; })[0];
  return a ? a.Nombre : 'sin área';
}

function listarUsuarios() {
  return { items: _usuariosSeguros().map(_usuarioPublico), roles: _roles() };
}

function crearUsuario(p, ctx) {
  const nombre = _texto(p.Nombre, 'Nombre', 80, true);
  const usuario = _texto(p.Usuario, 'Usuario', 40, true).toLowerCase();
  if (!/^[a-z0-9][a-z0-9._\-]{2,39}$/.test(usuario)) {
    throw _error('El usuario debe tener entre 3 y 40 caracteres: letras sin acento, números, punto, guion o guion bajo.');
  }
  const rol = _opcion(p.Rol, 'El rol', _roles());
  _validarPassword(p.Password, usuario);
  const nuevo = _nuevoUsuario(nombre, usuario, p.Password, rol, _descargaParaRol(p, rol), _areaParaRol(p, rol));
  _conBloqueo(function () {
    if (_leerTablaDirecto('Usuarios').some(function (u) { return u.Usuario === usuario; })) {
      throw _error('Ya existe un usuario con ese nombre.', 'DUPLICADO');
    }
    _agregarFila('Usuarios', nuevo);
  });
  _auditarSeguro(ctx.usuario, 'USUARIO_CREADO', '', usuario + ' (' + rol + ', ' + _nombreArea(nuevo.AreaID) + ')');
  return _usuarioPublico(nuevo);
}

/** Impide dejar el sistema sin ningún administrador activo. */
function _exigirOtroAdmin(lista, id) {
  if (!lista.some(function (u) { return u.ID !== id && u.Activo && u.Rol === ROL.ADMIN; })) {
    throw _error('Debe quedar al menos un administrador activo.');
  }
}

/** El nombre de usuario no se modifica: identifica al autor en Documentos y Auditoria. */
function actualizarUsuario(p, ctx) {
  const id = _id(p.ID, 'El usuario');
  const cambios = {
    Nombre: _texto(p.Nombre, 'Nombre', 80, true),
    Rol: _opcion(p.Rol, 'El rol', _roles())
  };
  cambios.PuedeDescargar = _descargaParaRol(p, cambios.Rol);
  cambios.AreaID = _areaParaRol(p, cambios.Rol);
  const actual = _usuariosSeguros().filter(function (u) { return u.ID === id; })[0];
  if (!actual) throw _error('El usuario no existe.', 'NO_ENCONTRADO');
  if (p.Password) {
    if (id === ctx.usuario.ID) throw _error('Para cambiar su propia contraseña use la opción «Cambiar contraseña».');
    _validarPassword(p.Password, actual.Usuario);
    cambios.Salt = _nuevaSal();
    cambios.PasswordHash = _hashPassword(p.Password, cambios.Salt);
  }
  const nuevo = _conBloqueo(function () {
    if (cambios.Rol !== ROL.ADMIN) _exigirOtroAdmin(_leerTablaDirecto('Usuarios'), id);
    return _actualizarFila('Usuarios', id, cambios);
  });
  _auditarSeguro(ctx.usuario, 'USUARIO_MODIFICADO', '',
    nuevo.Usuario + ' (' + nuevo.Rol + ', ' + _nombreArea(nuevo.AreaID) + ')' + (p.Password ? ' — contraseña restablecida' : ''));
  return _usuarioPublico(nuevo);
}

function cambiarEstadoUsuario(p, ctx) {
  const id = _id(p.ID, 'El usuario');
  const activo = p.Activo === true;
  if (id === ctx.usuario.ID) throw _error('No puede desactivar su propio usuario.');
  const nuevo = _conBloqueo(function () {
    if (!activo) _exigirOtroAdmin(_leerTablaDirecto('Usuarios'), id);
    return _actualizarFila('Usuarios', id, { Activo: activo });
  });
  _auditarSeguro(ctx.usuario, activo ? 'USUARIO_ACTIVADO' : 'USUARIO_DESACTIVADO', '', nuevo.Usuario);
  return _usuarioPublico(nuevo);
}
