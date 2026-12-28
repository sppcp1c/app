/** Pruebas del backend: node --test tests/backend.test.js */
const test = require('node:test'), assert = require('node:assert/strict'), crypto = require('crypto');
const { crearEntorno } = require('./entorno-gas.js');

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const pdf = (t, n = 0) => Buffer.concat([Buffer.from('%PDF-1.4 ' + t), Buffer.alloc(n, 65)]);

function preparar() {
  const e = crearEntorno();
  e.ctx._setup();
  const clave = /contraseña: (\S+)/.exec(e.logs.join('\n'))[1];
  const bien = (a, d, t) => { const r = e.api(a, d, t); assert.equal(r.ok, true, a + ': ' + r.error); return r.data; };
  const mal = (a, d, t, codigo) => { const r = e.api(a, d, t); assert.equal(r.ok, false, a + ' debía fallar'); if (codigo) assert.equal(r.codigo, codigo, r.error); return r; };
  const admin = bien('loginAdmin', { usuario: 'admin', password: clave }).token;
  const areas = Object.fromEntries(bien('listarAreas', {}, admin).items.map((a) => [a.Nombre, a.ID]));
  const usuario = (Usuario, Rol, extra) => {
    bien('crearUsuario', { Nombre: 'N ' + Usuario, Usuario, Rol, AreaID: areas['Médica'], Password: 'secreta-2025x', ...extra }, admin);
    return bien('loginAdmin', { usuario: Usuario, password: 'secreta-2025x' }).token;
  };
  const area = bien('listarAreas', {}, admin).items[0];
  const iniciar = (b, o = {}) => ({ nombre: 'informe.pdf', mime: '', tamanio: b.length, hash: sha(b), Anio: 2025, AreaID: area.ID, Titulo: 'Informe', DescripcionCorta: 'Desc', ...o });
  const subir = (t, b, o) => {
    let r = bien('iniciarCarga', iniciar(b, o), t);
    const { cargaId, fragmento } = r;
    while (r.recibido < b.length) r = bien('subirFragmento', { cargaId, desde: r.recibido, base64: b.subarray(r.recibido, r.recibido + fragmento).toString('base64') }, t);
    return bien('subirDocumento', { cargaId }, t);
  };
  return { areas, e, clave, admin, bien, mal, usuario, area, iniciar, subir };
}

test('PBKDF2 coincide con la implementación de referencia', () => {
  const { ctx } = crearEntorno();
  for (const n of [1, 2, 1000]) {
    const k = crypto.randomBytes(32), s = crypto.randomBytes(32);
    assert.equal(ctx._pbkdf2([...new Int8Array(k)], [...s], n), crypto.pbkdf2Sync(k, s, n, 32, 'sha256').toString('hex'));
  }
});

test('_setup es idempotente, migra columnas y no pisa datos', () => {
  const { e, admin, subir, bien } = preparar();
  subir(admin, pdf('a'));
  const antes = JSON.stringify(e.hoja('Documentos').celdas), props = JSON.stringify(e.props);
  e.ctx._setup(); e.ctx._setup();
  assert.equal(JSON.stringify(e.hoja('Documentos').celdas), antes);
  assert.equal(JSON.stringify(e.props), props);
  assert.equal(e.hoja('Areas').getLastRow(), 12);
  // Falta una columna y las existentes están en otro orden: se agrega al final.
  e.hoja('Areas').celdas.forEach((f) => { f.splice(2, 1); f.reverse(); });
  e.ctx._setup();
  assert.deepEqual(e.hoja('Areas').celdas[0], ['AreasOcultas', 'Perfil', 'Orden', 'Activo', 'Nombre', 'ID', 'Descripcion']);
  assert.equal(bien('listarAreas', {}, admin).items[0].Nombre, 'Médica');
});

test('_setup rechaza una carpeta compartida por enlace', () => {
  const { e } = preparar();
  e.carpetas.get(e.props.DRIVE_FOLDER_ID).acceso = 'ANYONE_WITH_LINK';
  assert.throws(() => e.ctx._setup(), /compartida por enlace/);
});

test('sesiones: token obligatorio, cierre, contraseña y desactivación', () => {
  const { e, admin, bien, mal, usuario } = preparar();
  mal('listarDocumentos', {}, undefined, 'SESION'); mal('listarDocumentos', {}, 'f'.repeat(64), 'SESION');
  const t1 = usuario('ana', 'OPERADOR');
  const t2 = bien('loginAdmin', { usuario: 'ANA', password: 'secreta-2025x' }).token;
  bien('logout', {}, t2); mal('verificarSesion', {}, t2, 'SESION');
  mal('cambiarPassword', { actual: 'mala', nueva: 'otraclave-2025' }, t1, 'CREDENCIALES');
  const t3 = bien('cambiarPassword', { actual: 'secreta-2025x', nueva: 'otraclave-2025' }, t1).token;
  mal('verificarSesion', {}, t1, 'SESION'); bien('verificarSesion', {}, t3);
  const ana = bien('listarUsuarios', {}, admin).items.find((u) => u.Usuario === 'ana');
  bien('cambiarEstadoUsuario', { ID: ana.ID, Activo: false }, admin);
  mal('verificarSesion', {}, t3, 'SESION'); mal('loginAdmin', { usuario: 'ana', password: 'otraclave-2025' }, null, 'CREDENCIALES');
  const planilla = JSON.stringify(['Usuarios', 'Auditoria'].map((n) => e.hoja(n).celdas));
  for (const s of [t3, admin, 'secreta-2025x', 'otraclave-2025']) assert.ok(!planilla.includes(s));
});

test('bloqueo por intentos fallidos', () => {
  const { mal, clave } = preparar();
  for (let i = 0; i < 5; i++) mal('loginAdmin', { usuario: 'admin', password: 'x' }, null, 'CREDENCIALES');
  mal('loginAdmin', { usuario: 'admin', password: clave }, null, 'BLOQUEADO');
});

test('matriz de permisos validada en el servidor', () => {
  const { admin, bien, mal, usuario, subir, iniciar } = preparar();
  const op = usuario('oper', 'OPERADOR'), op2 = usuario('oper2', 'OPERADOR'), con = usuario('cons', 'CONSULTA'), con2 = usuario('cons2', 'CONSULTA', { PuedeDescargar: true });
  const d = subir(op, pdf('uno'));
  const meta = { ID: d.ID, Anio: 2024, AreaID: d.AreaID, Titulo: 'Nuevo', DescripcionCorta: 'x' };
  mal('iniciarCarga', iniciar(pdf('z')), con, 'PERMISO');
  mal('actualizarDocumento', meta, con, 'PERMISO'); mal('actualizarDocumento', meta, op2, 'PERMISO');
  assert.equal(bien('actualizarDocumento', meta, op).Anio, 2024);
  for (const a of ['archivarDocumento', 'eliminarDocumento', 'listarUsuarios', 'crearUsuario', 'actualizarUsuario', 'cambiarEstadoUsuario', 'crearArea', 'actualizarArea', 'eliminarArea', 'listarAuditoria', 'actualizarConfiguracion', 'obtenerConfiguracion'])
    for (const t of [op, con]) mal(a, { ID: d.ID }, t, 'PERMISO');
  mal('descargarDocumento', { ID: d.ID }, con, 'PERMISO'); bien('visualizarDocumento', { ID: d.ID }, con); bien('descargarDocumento', { ID: d.ID }, con2);
  const visto = JSON.stringify(bien('listarDocumentos', {}, con));
  for (const s of ['DriveFileID', 'HashArchivo', 'NombreAlmacenado', 'carp']) assert.ok(!visto.includes(s), s);
  const yo = bien('listarUsuarios', {}, admin).items;
  assert.ok(!JSON.stringify(yo).match(/pbkdf2|Salt|Huella/));
  mal('actualizarUsuario', { ID: yo.find((u) => u.Usuario === 'admin').ID, Nombre: 'A', Rol: 'CONSULTA' }, admin);
  mal('toString', {}, admin, 'RUTA'); mal('_setup', {}, admin, 'RUTA');
});

test('carga por fragmentos: archivo de 13 MB íntegro, con falla de red de Drive intermedia', () => {
  const { e, admin, bien, subir } = preparar();
  const b = Buffer.concat([pdf('grande'), crypto.randomBytes(13 * 1048576 + 17)]);
  e.fallas.fragmento = 1;
  const d = subir(admin, b);
  let r = { siguiente: 0 }, partes = [];
  while (r.siguiente !== null) { r = bien('descargarDocumento', { ID: d.ID, desde: r.siguiente }, admin); partes.push(Buffer.from(r.base64, 'base64')); }
  assert.equal(sha(Buffer.concat(partes)), sha(b)); assert.ok(partes.length > 1);
  assert.equal(bien('listarAuditoria', { accion: 'DESCARGA' }, admin).total, 1);
});

test('no se puede leer un fragmento sin abrir (y auditar) el documento', () => {
  const { admin, mal, subir } = preparar();
  const d = subir(admin, pdf('x', 100));
  mal('visualizarDocumento', { ID: d.ID, desde: 5 }, admin, 'PASE');
});

test('validación de contenido, formato, tamaño y campos', () => {
  const { e, admin, bien, mal, iniciar, usuario } = preparar();
  const b = Buffer.from('esto no es un pdf ni nada parecido');
  let c = bien('iniciarCarga', iniciar(b), admin);
  mal('subirDocumento', { cargaId: c.cargaId }, admin, 'CARGA_INCOMPLETA');
  mal('subirFragmento', { cargaId: c.cargaId, desde: 0, base64: b.toString('base64') }, admin, 'CONTENIDO');
  const zip = Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), Buffer.from('xl/workbook.xml')]);
  c = bien('iniciarCarga', iniciar(zip, { nombre: 'a.docx' }), admin);
  bien('subirFragmento', { cargaId: c.cargaId, desde: 0, base64: zip.toString('base64') }, admin);
  mal('subirDocumento', { cargaId: c.cargaId }, admin, 'CONTENIDO');
  const p = pdf('hash falso');
  c = bien('iniciarCarga', iniciar(p, { hash: 'a'.repeat(64) }), admin);
  bien('subirFragmento', { cargaId: c.cargaId, desde: 0, base64: p.toString('base64') }, admin);
  mal('subirDocumento', { cargaId: c.cargaId }, admin, 'INTEGRIDAD');
  assert.ok([...e.archivos.values()].every((a) => a.papelera));
  for (const o of [{ nombre: 'a.exe' }, { nombre: 'a.pdf.html' }, { nombre: 'constructor' }, { mime: 'text/html' }, { tamanio: 51 * 1048576 }, { tamanio: 0 }, { Titulo: ' ' }, { DescripcionCorta: '' }, { Anio: '' }, { Anio: 3000 }, { AreaID: 'x' }, { AreaID: crypto.randomUUID() }, { FechaDocumento: '2025-02-31' }, { Titulo: { a: 1 } }])
    mal('iniciarCarga', iniciar(p, o), admin, 'VALIDACION');
  c = bien('iniciarCarga', iniciar(p), admin);
  mal('subirFragmento', { cargaId: c.cargaId, desde: 0, base64: 'AAAA' }, usuario('otro', 'OPERADOR'), 'CARGA_PERDIDA');
  bien('cancelarCarga', { cargaId: c.cargaId }, admin); mal('subirDocumento', { cargaId: c.cargaId }, admin, 'CARGA_PERDIDA');
});

test('duplicados por hash y por nombre + tamaño; reintento de confirmación', () => {
  const { e, admin, bien, mal, iniciar, subir } = preparar();
  const a = pdf('aaa'), b = pdf('bbb');
  const d = subir(admin, a);
  mal('iniciarCarga', iniciar(a, { nombre: 'otro.pdf' }), admin, 'DUPLICADO');
  mal('iniciarCarga', iniciar(b), admin, 'SIMILAR');
  const c = bien('iniciarCarga', iniciar(b, { confirmarSimilar: true }), admin);
  bien('subirFragmento', { cargaId: c.cargaId, desde: 0, base64: b.toString('base64') }, admin);
  const x = bien('subirDocumento', { cargaId: c.cargaId }, admin), y = bien('subirDocumento', { cargaId: c.cargaId }, admin);
  assert.equal(x.ID, y.ID); assert.equal(e.hoja('Documentos').getLastRow(), 3);
  mal('cancelarCarga', { cargaId: c.cargaId }, admin); bien('visualizarDocumento', { ID: x.ID }, admin);
  bien('eliminarDocumento', { ID: d.ID }, admin); subir(admin, a, { nombre: 'nuevo.pdf' });
  mal('archivarDocumento', { ID: d.ID, archivar: false }, admin, 'DUPLICADO');
});

test('textos riesgosos se guardan literales (fórmulas, fechas, números)', () => {
  const { e, admin, bien, subir } = preparar();
  const casos = ['=IMPORTXML("http://x")', '+54 11', '-5', '@x', "'a", '1/2', '007', 'true', '<img src=x onerror=alert(1)>'];
  casos.forEach((t, i) => subir(admin, pdf('c' + i), { Titulo: t, nombre: i + '.pdf' }));
  const titulos = bien('listarDocumentos', { orden: 'Titulo' }, admin).items.map((d) => d.Titulo);
  assert.deepEqual(titulos.sort(), casos.sort());
  assert.ok(!JSON.stringify(e.hoja('Documentos').celdas).includes('#FORMULA!'));
});

test('búsqueda combinada, sin acentos, en contenido, y paginación', () => {
  const { e, admin, bien, mal, subir } = preparar();
  const areas = bien('listarAreas', {}, admin).items;
  for (let i = 0; i < 25; i++) subir(admin, pdf('n' + i), { nombre: 'd' + i + '.pdf', Titulo: 'Evaluación ' + i, Anio: i % 2 ? 2024 : 2025, AreaID: areas[i % 3].ID });
  subir(admin, pdf("contiene hidroterapia d'agua"), { nombre: 'z.pdf', Titulo: 'Otro' });
  const p3 = bien('listarDocumentos', { pagina: 3, tamanioPagina: 10 }, admin);
  assert.deepEqual([p3.total, p3.paginas, p3.items.length], [26, 3, 6]);
  assert.equal(bien('buscarDocumentos', { texto: 'EVALUACION' }, admin).total, 25);
  const r = bien('buscarDocumentos', { texto: 'evaluacion', anio: 2024, areaId: areas[0].ID, extension: 'pdf', usuario: 'admin', estado: 'Activo' }, admin);
  assert.equal(r.total, 4);
  assert.ok(r.items.every((d) => d.Anio === 2024 && d.AreaID === areas[0].ID));
  const h = bien('buscarDocumentos', { texto: "hidroterapia d'agua" }, admin);
  assert.equal(h.total, 1); assert.equal(h.items[0].enContenido, true);
  e.fallas.busqueda = true;
  const f = bien('buscarDocumentos', { texto: 'evaluacion 7' }, admin); assert.ok(f.aviso); assert.equal(f.total, 2);
  assert.equal(bien('listarDocumentos', { desde: '2099-01-01' }, admin).total, 0);
  mal('listarDocumentos', { desde: '2025-02-01', hasta: '2025-01-01' }, admin);
});

test('archivar, papelera, restaurar y eliminación definitiva', () => {
  const { e, admin, bien, mal, subir, usuario } = preparar();
  const op = usuario('oper', 'OPERADOR'), d = subir(op, pdf('q'));
  bien('archivarDocumento', { ID: d.ID }, admin); assert.equal(bien('listarDocumentos', {}, op).total, 0);
  assert.equal(bien('listarDocumentos', { estado: 'Archivado' }, op).total, 1);
  mal('eliminarDocumento', { ID: d.ID, definitivo: true }, admin);
  bien('eliminarDocumento', { ID: d.ID }, admin);
  mal('visualizarDocumento', { ID: d.ID }, op, 'NO_ENCONTRADO'); mal('listarDocumentos', { estado: 'Eliminado' }, op);
  assert.ok([...e.archivos.values()].every((a) => !a.papelera));
  bien('archivarDocumento', { ID: d.ID, archivar: false }, admin); bien('visualizarDocumento', { ID: d.ID }, op);
  bien('eliminarDocumento', { ID: d.ID }, admin); bien('eliminarDocumento', { ID: d.ID, definitivo: true }, admin);
  assert.equal(e.hoja('Documentos').getLastRow(), 1); assert.ok([...e.archivos.values()].every((a) => a.papelera));
  const acc = bien('listarAuditoria', { tamanioPagina: 100 }, admin).acciones;
  for (const a of ['LOGIN', 'CARGA', 'ARCHIVO', 'RESTAURACION', 'ELIMINACION', 'ELIMINACION_DEFINITIVA', 'VISUALIZACION', 'USUARIO_CREADO']) assert.ok(acc.includes(a), a);
});

test('áreas: renombrar propaga, no se elimina con documentos, inactiva no recibe', () => {
  const { e, admin, bien, mal, subir, area, iniciar } = preparar();
  const d = subir(admin, pdf('w'));
  bien('actualizarArea', { ID: area.ID, Nombre: 'Salud', Activo: false }, admin);
  assert.equal(bien('obtenerDocumento', { ID: d.ID }, admin).AreaNombre, 'Salud');
  mal('eliminarArea', { ID: area.ID }, admin); mal('crearArea', { Nombre: 'psicologica' }, admin, 'DUPLICADO');
  mal('iniciarCarga', iniciar(pdf('v')), admin);
  const n = bien('crearArea', { Nombre: 'Nueva' }, admin); bien('eliminarArea', { ID: n.ID }, admin);
  assert.equal(e.hoja('Areas').getLastRow(), 12);
});

test('DOC: conversión real por copia temporal, o aviso si falla', () => {
  const { e, admin, bien, subir } = preparar();
  const b = Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(100)]);
  const d = subir(admin, b, { nombre: 'viejo.doc' });
  assert.equal(bien('visualizarDocumento', { ID: d.ID }, admin).formato, 'pdf');
  assert.ok(![...e.archivos.values()].some((a) => a.copia));
  e.fallas.conversion = true;
  assert.equal(bien('visualizarDocumento', { ID: d.ID }, admin).vistaPrevia, false);
});

test('dashboard, configuración y errores internos sin detalles', () => {
  const { e, admin, bien, mal, subir, usuario } = preparar();
  subir(admin, pdf('k')); const con = usuario('cons', 'CONSULTA');
  const x = bien('obtenerDashboard', {}, admin); assert.equal(x.totalDocumentos, 1); assert.equal(x.documentosAnio, 1); assert.equal(x.areas, 11);
  assert.ok(bien('obtenerDashboard', {}, con).actividad.every((a) => a.Usuario === 'N cons'));
  assert.deepEqual(bien('obtenerEstadisticas', {}, con).porAnio, [{ etiqueta: '2025', valor: 1 }]);
  mal('actualizarConfiguracion', { NombreSistema: 'X', ColorPrincipal: 'red;}', ColorSecundario: '#000000', LimiteArchivoMB: 5 }, admin);
  mal('actualizarConfiguracion', { NombreSistema: 'X', LogoURL: 'javascript:alert(1)', ColorPrincipal: '#000000', ColorSecundario: '#000000', LimiteArchivoMB: 5 }, admin);
  assert.equal(bien('actualizarConfiguracion', { NombreSistema: 'X', ColorPrincipal: '#000000', ColorSecundario: '#000000', LimiteArchivoMB: 5 }, admin).LimiteArchivoMB, 5);
  mal('registrarAccion', { accion: 'ELIMINACION' }, con);
  e.ctx.UrlFetchApp.fetch = () => { throw new Error('secreto interno'); };
  const d = bien('listarDocumentos', {}, admin).items[0];
  const r = mal('visualizarDocumento', { ID: d.ID }, admin, 'INTERNO'); assert.ok(!r.error.includes('secreto'));
  assert.equal(JSON.parse(e.post('no json')).ok, false); assert.equal(JSON.parse(e.ctx.doGet().texto).ok, true);
});

test('volumen: 5000 documentos', () => {
  const { e, admin, bien, area } = preparar();
  const h = e.hoja('Documentos'), enc = h.celdas[0]; h.maxF = 6000;
  for (let i = 0; i < 5000; i++) { const o = { ID: crypto.randomUUID(), Anio: '2025', FechaCarga: new Date(1.7e12 + i * 1e6).toISOString(), AreaID: area.ID, AreaNombre: area.Nombre, Titulo: 'Informe de evaluación número ' + i, DescripcionCorta: 'Descripción '.repeat(12), NombreOriginal: i + '.pdf', NombreAlmacenado: 'n', Extension: 'pdf', MimeType: 'application/pdf', TamanioBytes: '1000', DriveFileID: crypto.randomUUID(), HashArchivo: sha(String(i)), PalabrasClave: '', SubidoPor: 'admin', Estado: 'Activo', FechaModificacion: '' }; h.celdas.push(enc.map((c) => o[c])); }
  e.ctx._tablaModificada('Documentos');
  bien('listarDocumentos', {}, admin);
  const directo = e.ctx._leerTablaDirecto; let lecturas = 0;
  e.ctx._leerTablaDirecto = (n) => { if (n === 'Documentos') lecturas++; return directo(n); };
  const r = bien('buscarDocumentos', { texto: 'evaluacion 4999' }, admin);
  assert.equal(r.total, 1); assert.equal(lecturas, 0, 'debe servirse desde caché');
});

/** Un documento por área; devuelve qué áreas ve cada token por todos los caminos posibles. */
function escenario() {
  const x = preparar(), { admin, bien, mal, subir, areas } = x, docs = {};
  Object.keys(areas).forEach((n, i) => { docs[n] = subir(admin, pdf('secreto-' + i), { nombre: i + '.pdf', Titulo: 'Doc ' + n, AreaID: areas[n] }); });
  const ve = (t) => {
    const l = bien('listarDocumentos', { tamanioPagina: 100, estado: 'Todos' }, t).items.map((d) => d.AreaNombre).sort();
    assert.deepEqual(bien('buscarDocumentos', { texto: 'secreto', tamanioPagina: 100 }, t).items.map((d) => d.AreaNombre).sort(), l, 'búsqueda en contenido');
    assert.equal(bien('obtenerDashboard', {}, t).totalDocumentos, l.length);
    assert.deepEqual(bien('obtenerEstadisticas', {}, t).porArea.map((a) => a.etiqueta).sort(), l);
    for (const n of Object.keys(docs)) for (const a of ['obtenerDocumento', 'visualizarDocumento']) (l.includes(n) ? bien : mal)(a, { ID: docs[n].ID }, t, l.includes(n) ? undefined : 'NO_ENCONTRADO');
    return l;
  };
  return { ...x, docs, ve, todas: Object.keys(areas).sort() };
}

test('acceso por área: quién ve qué, por todos los caminos', () => {
  const { areas, usuario, ve, todas, admin, bien, mal, docs } = escenario();
  const en = (n) => ({ AreaID: areas[n] });
  assert.deepEqual(ve(usuario('med', 'OPERADOR')), ['Médica']);
  assert.deepEqual(ve(usuario('leg', 'CONSULTA', { ...en('Legal'), PuedeDescargar: true })), ['Legal']);
  assert.deepEqual(ve(usuario('crim', 'CONSULTA', en('Criminológica'))), todas);
  assert.deepEqual(ve(usuario('cons', 'CONSULTA', en('Consejo'))), todas);
  assert.deepEqual(ve(usuario('coord', 'OPERADOR', en('Coordinación'))), todas);
  assert.deepEqual(ve(usuario('adminlegal', 'ADMINISTRADOR', en('Legal'))), ['Legal']);
  mal('crearUsuario', { Nombre: 'x', Usuario: 'sinarea', Rol: 'CONSULTA', Password: 'secreta-2025x' }, admin);
  const med = bien('loginAdmin', { usuario: 'med', password: 'secreta-2025x' }).token;
  mal('descargarDocumento', { ID: docs.Legal.ID }, med, 'NO_ENCONTRADO');
  assert.deepEqual(bien('listarAreas', {}, med).items.map((a) => a.Nombre), ['Médica']);
});

test('usuario sin área (instalación anterior) no ve nada', () => {
  const { e, usuario, ve } = escenario(), t = usuario('viejo', 'OPERADOR'), h = e.hoja('Usuarios');
  h.celdas.find((f) => f.includes('viejo'))[h.celdas[0].indexOf('AreaID')] = '';
  e.ctx._tablaModificada('Usuarios');
  assert.deepEqual(ve(t), []);
});

test('ADMINMAESTRO ve todo y no puede hacer nada más', () => {
  const { e, areas, usuario, ve, todas, admin, bien, mal, docs, iniciar } = escenario();
  const t = usuario('maestro', 'ADMINMAESTRO', { PuedeDescargar: true });
  assert.deepEqual(ve(t), todas);
  const permitidas = ['configuracionPublica', 'loginAdmin', 'logout', 'verificarSesion', 'cambiarPassword', 'listarDocumentos', 'buscarDocumentos', 'obtenerDocumento', 'visualizarDocumento', 'listarAreas', 'obtenerDashboard', 'obtenerEstadisticas', 'registrarAccion'];
  const d = docs.Legal;
  for (const r of Object.keys(e.ctx._rutas()).filter((r) => !permitidas.includes(r)))
    mal(r, { ...iniciar(pdf('nuevo')), ID: d.ID, AreaID: areas.Legal, Ocultas: [] }, t, 'PERMISO');
  assert.deepEqual(Object.values(bien('obtenerDocumento', { ID: d.ID }, t).puede), [false, false, false, false]);
});

test('Coordinación restringe a Criminológica y Consejo, y nadie más puede', () => {
  const { areas, usuario, ve, todas, bien, mal, admin, docs } = escenario();
  const en = (n) => ({ AreaID: areas[n] });
  const crim = usuario('crim', 'OPERADOR', en('Criminológica')), cons = usuario('cons', 'CONSULTA', en('Consejo')), coord = usuario('coord', 'OPERADOR', en('Coordinación'));
  const pedido = { AreaID: areas['Criminológica'], Ocultas: [areas['Médica'], areas['Psicológica']] };
  for (const t of [crim, cons, usuario('med', 'OPERADOR'), usuario('adl', 'ADMINISTRADOR', en('Legal')), usuario('coordc', 'CONSULTA', en('Coordinación'))]) { mal('actualizarAccesos', pedido, t, 'PERMISO'); mal('obtenerAccesos', {}, t, 'PERMISO'); }
  bien('visualizarDocumento', { ID: docs['Médica'].ID }, crim);
  bien('actualizarAccesos', pedido, coord);
  assert.deepEqual(ve(crim), todas.filter((n) => !['Médica', 'Psicológica'].includes(n)));
  assert.deepEqual(ve(cons), todas); assert.deepEqual(ve(coord), todas);
  mal('actualizarAccesos', { AreaID: areas['Criminológica'], Ocultas: [areas['Criminológica']] }, coord);
  mal('actualizarAccesos', { AreaID: areas.Legal, Ocultas: [] }, coord); mal('actualizarAccesos', { AreaID: areas['Coordinación'], Ocultas: [] }, coord);
  assert.equal(bien('listarAuditoria', { accion: 'RESTRICCION' }, admin).total, 1);
  bien('actualizarArea', { ID: areas['Criminológica'], Nombre: 'Área C' }, admin); // renombrar no cambia permisos
  assert.equal(bien('listarDocumentos', {}, crim).total, todas.length - 2);
  bien('actualizarAccesos', { ...pedido, Ocultas: [] }, coord); assert.equal(bien('listarDocumentos', {}, crim).total, todas.length);
});

test('cargar y mover: sólo en áreas habilitadas; sin filtrar datos ajenos', () => {
  const { areas, usuario, subir, bien, mal, iniciar, docs } = escenario();
  const med = usuario('med', 'OPERADOR'), crim = usuario('crim', 'OPERADOR', { AreaID: areas['Criminológica'] }), coord = usuario('coord', 'OPERADOR', { AreaID: areas['Coordinación'] });
  mal('iniciarCarga', iniciar(pdf('m'), { AreaID: areas.Legal }), med, 'PERMISO'); mal('iniciarCarga', iniciar(pdf('m'), { AreaID: areas.Legal }), crim, 'PERMISO');
  subir(coord, pdf('de coordinación'), { AreaID: areas.Legal, nombre: 'c.pdf' });
  const d = subir(med, pdf('m'), { nombre: 'm.pdf' });
  mal('actualizarDocumento', { ID: d.ID, Anio: 2025, AreaID: areas.Legal, Titulo: 'x', DescripcionCorta: 'x' }, med, 'PERMISO');
  // El mismo archivo ya existe en Legal: Médica no debe enterarse.
  const i = Object.keys(areas).indexOf('Legal'), b = pdf('secreto-' + i);
  const r = subir(med, b, { nombre: 'copia.pdf' }); assert.equal(r.AreaNombre, 'Médica');
  // Permiso retirado entre el inicio y el final de la carga.
  const admin2 = usuario('adm2', 'ADMINISTRADOR', { AreaID: areas['Coordinación'] }), n = pdf('tardío');
  const c = bien('iniciarCarga', iniciar(n, { nombre: 't.pdf' }), med);
  bien('subirFragmento', { cargaId: c.cargaId, desde: 0, base64: n.toString('base64') }, med);
  const u = bien('listarUsuarios', {}, admin2).items.find((x) => x.Usuario === 'med');
  bien('actualizarUsuario', { ...u, AreaID: areas.Legal }, admin2);
  mal('subirDocumento', { cargaId: c.cargaId }, med, 'PERMISO');
  mal('obtenerDocumento', { ID: d.ID }, med, 'NO_ENCONTRADO');
});

test('auditoría y áreas no revelan documentos ajenos a un administrador restringido', () => {
  const { areas, usuario, bien, mal, admin, docs } = escenario();
  const t = usuario('adl', 'ADMINISTRADOR', { AreaID: areas.Legal });
  bien('eliminarDocumento', { ID: docs.Trabajo.ID }, admin); bien('eliminarDocumento', { ID: docs.Trabajo.ID, definitivo: true }, admin);
  const a = JSON.stringify(bien('listarAuditoria', { tamanioPagina: 100 }, t)); assert.ok(a.includes('Doc Legal')); assert.ok(!/Doc (Médica|Trabajo|Consejo)/.test(a));
  assert.ok(!/Doc (Médica|Consejo)/.test(JSON.stringify(bien('obtenerDashboard', {}, t))));
  assert.ok(JSON.stringify(bien('listarAuditoria', { tamanioPagina: 100 }, admin)).includes('Doc Trabajo'));
  assert.equal(bien('listarAreas', {}, t).items.find((x) => x.Nombre === 'Médica').Documentos, null);
  for (const x of ['eliminarDocumento', 'archivarDocumento']) mal(x, { ID: docs['Médica'].ID }, t, 'NO_ENCONTRADO');
  mal('eliminarArea', { ID: areas.Consejo }, admin);
});
