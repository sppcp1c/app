/**
 * COORDINACIÓN — Auth.gs
 * Contraseñas, sesiones y permisos.
 *
 * Las sesiones viven en CacheService (memoria del servidor), indexadas por el SHA-256 del
 * token: no se escriben en Sheets y el token en claro sólo lo tiene el navegador.
 */

/* ---------- Contraseñas ---------- */

/** Formato guardado: pbkdf2$<iteraciones>$<hash hex>. */
function _hashPassword(clave, salHex, iteraciones) {
  const n = iteraciones || PBKDF2_ITERACIONES;
  const previa = Utilities.computeHmacSha256Signature(clave, _propObligatoria('APP_PEPPER'), Utilities.Charset.UTF_8);
  const sal = salHex.match(/../g).map(function (h) { return parseInt(h, 16); });
  return 'pbkdf2$' + n + '$' + _pbkdf2(previa, sal, n);
}

function _verificarPassword(clave, usuario) {
  const m = /^pbkdf2\$(\d+)\$[0-9a-f]{64}$/.exec(usuario.PasswordHash);
  return !!m && _iguales(_hashPassword(clave, usuario.Salt, Number(m[1])), usuario.PasswordHash);
}

function _validarPassword(clave, nombreUsuario) {
  if (typeof clave !== 'string' || clave.length < PASSWORD_MINIMO || clave.length > 128) {
    throw _error('La contraseña debe tener entre ' + PASSWORD_MINIMO + ' y 128 caracteres.');
  }
  if (!/[a-záéíóúñ]/i.test(clave) || !/\d/.test(clave)) throw _error('La contraseña debe incluir letras y números.');
  if (nombreUsuario && clave.toLowerCase().indexOf(nombreUsuario) !== -1) {
    throw _error('La contraseña no puede contener el nombre de usuario.');
  }
  return clave;
}

function _nuevaSal() {
  return _sha256Hex(Utilities.getUuid() + Utilities.getUuid());
}

function _claveAleatoria() {
  return _sha256Hex(Utilities.getUuid() + Utilities.getUuid()).slice(0, 20) + 'a1';
}

/* ---------- Sesiones ---------- */

/** Huella de la contraseña vigente: al cambiarla, todas las sesiones anteriores dejan de valer. */
function _huella(usuario) {
  return _sha256Hex('huella:' + usuario.PasswordHash).slice(0, 24);
}

function _ttlSesion() {
  return Math.max(5, Math.min(360, Number(_prop('SESSION_TTL_MIN')) || 60)) * 60;
}

function _crearSesion(usuario) {
  const token = _sha256Hex(Utilities.getUuid() + Utilities.getUuid() + _propObligatoria('APP_PEPPER'));
  CacheService.getScriptCache().put('s:' + _sha256Hex(token),
    JSON.stringify({ uid: usuario.ID, huella: _huella(usuario), creada: Date.now() }), _ttlSesion());
  return token;
}

/** Usuarios sin hash ni sal: es la única versión que se guarda en caché. */
function _usuariosSeguros() {
  const clave = 'u:' + _versionTabla('Usuarios');
  let lista = _cacheLeer(clave);
  if (!lista) {
    lista = _leerTablaDirecto('Usuarios').map(function (u) {
      u.Huella = _huella(u);
      delete u.PasswordHash;
      delete u.Salt;
      return u;
    });
    _cacheGuardar(clave, lista, 60);
  }
  return lista;
}

/** Devuelve el usuario de la sesión o lanza un error con código SESION. */
function _autenticar(token) {
  const vencida = function () { return _error('Su sesión venció. Ingrese nuevamente.', 'SESION'); };
  if (typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(token)) throw vencida();
  const cache = CacheService.getScriptCache();
  const clave = 's:' + _sha256Hex(token);
  const crudo = cache.get(clave);
  if (!crudo) throw vencida();
  const s = JSON.parse(crudo);
  const u = _usuariosSeguros().filter(function (x) { return x.ID === s.uid; })[0];
  if (!u || !u.Activo || u.Huella !== s.huella || Date.now() - s.creada > SESION.ABSOLUTA_HORAS * 3600000) {
    cache.remove(clave);
    throw vencida();
  }
  cache.put(clave, crudo, _ttlSesion());
  return u;
}

function _datosSesion(u) {
  const area = _areaDeUsuario(u);
  return {
    usuario: { ID: u.ID, Nombre: u.Nombre, Usuario: u.Usuario, Rol: u.Rol, AreaNombre: area ? area.Nombre : '' },
    permisos: {
      administrar: u.Rol === ROL.ADMIN,
      cargar: u.Rol === ROL.ADMIN || u.Rol === ROL.OPERADOR,
      descargar: _puedeDescargar(u),
      restringir: _puedeRestringir(u),
      sinArea: !area && u.Rol !== ROL.MAESTRO
    }
  };
}

function _puedeDescargar(u) {
  return u.Rol === ROL.ADMIN || u.Rol === ROL.OPERADOR || (u.Rol === ROL.CONSULTA && u.PuedeDescargar === true);
}

/* ---------- Endpoints ---------- */

/** Ingreso de cualquier usuario del sistema. */
function loginAdmin(p) {
  const nombre = _texto(p.usuario, 'Usuario', 40, true).toLowerCase();
  const clave = typeof p.password === 'string' ? p.password.slice(0, 200) : '';
  const cache = CacheService.getScriptCache();
  const claveIntentos = 'i:' + _sha256Hex(nombre);
  const intentos = Number(cache.get(claveIntentos)) || 0;
  if (intentos >= SESION.INTENTOS_MAXIMOS) {
    throw _error('Demasiados intentos fallidos. Espere 15 minutos.', 'BLOQUEADO');
  }
  // El intento se cuenta antes del cálculo, para que varias pruebas simultáneas no eludan el límite.
  cache.put(claveIntentos, String(intentos + 1), SESION.BLOQUEO_SEGUNDOS);

  const u = _leerTablaDirecto('Usuarios').filter(function (x) { return x.Usuario === nombre; })[0];
  // Con un usuario inexistente se calcula igual un hash: el tiempo de respuesta no lo delata.
  const correcta = u ? _verificarPassword(clave, u) : (_hashPassword(clave, _nuevaSal()), false);
  if (!correcta || !u.Activo) {
    _auditarSeguro(u, 'LOGIN_FALLIDO', '', 'Usuario ingresado: ' + nombre);
    throw _error('Usuario o contraseña incorrectos.', 'CREDENCIALES');
  }
  cache.remove(claveIntentos);
  const token = _crearSesion(u);
  _conBloqueo(function () { _actualizarFila('Usuarios', u.ID, { UltimoAcceso: new Date().toISOString() }); });
  _auditarSeguro(u, 'LOGIN', '', 'Inicio de sesión');
  return Object.assign({ token: token }, _datosSesion(u));
}

function logout(p, ctx) {
  CacheService.getScriptCache().remove('s:' + _sha256Hex(ctx.token));
  _auditarSeguro(ctx.usuario, 'LOGOUT', '', 'Cierre de sesión');
  return {};
}

function verificarSesion(p, ctx) {
  return Object.assign(_datosSesion(ctx.usuario), { configuracion: obtenerConfiguracion() });
}

/** Cambia la contraseña propia, cierra las demás sesiones y entrega un token nuevo. */
function cambiarPassword(p, ctx) {
  const cache = CacheService.getScriptCache();
  const clave = 'p:' + ctx.usuario.ID;
  const intentos = Number(cache.get(clave)) || 0;
  if (intentos >= SESION.INTENTOS_MAXIMOS) throw _error('Demasiados intentos fallidos. Espere 15 minutos.', 'BLOQUEADO');
  cache.put(clave, String(intentos + 1), SESION.BLOQUEO_SEGUNDOS);

  const u = _leerTablaDirecto('Usuarios').filter(function (x) { return x.ID === ctx.usuario.ID; })[0];
  if (!_verificarPassword(String(p.actual || ''), u)) throw _error('La contraseña actual no es correcta.', 'CREDENCIALES');
  cache.remove(clave);
  _validarPassword(p.nueva, u.Usuario);
  if (p.nueva === p.actual) throw _error('La contraseña nueva debe ser distinta de la actual.');
  const sal = _nuevaSal();
  const hash = _hashPassword(p.nueva, sal);
  const nuevo = _conBloqueo(function () {
    return _actualizarFila('Usuarios', u.ID, { PasswordHash: hash, Salt: sal });
  });
  _auditarSeguro(ctx.usuario, 'CAMBIO_PASSWORD', '', 'Contraseña propia actualizada');
  return { token: _crearSesion(nuevo) };
}
