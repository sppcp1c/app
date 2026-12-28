/** Administración de usuarios. */
import { api } from './api.js';
import { actual } from './auth.js';
import { $, avisar, cargando, confirmar, fallo, fecha, fechaHora, formulario, html, icono, nombreRol, pintar } from './utils.js';

export async function iniciar(raiz) {
  const zona = $('#u-lista', raiz);
  let items = [], roles = [], areas = [];
  async function listar() {
    pintar(zona, cargando());
    try { [{ items, roles }, { items: areas }] = await Promise.all([api('listarUsuarios'), api('listarAreas')]); } catch (e) { fallo(zona, e, listar); return; }
    pintar(zona, html`<table class="tabla"><thead><tr><th scope="col">Nombre</th><th scope="col">Usuario</th><th scope="col">Área</th><th scope="col">Rol</th><th scope="col">Descarga</th><th scope="col">Estado</th><th scope="col">Alta</th><th scope="col">Último acceso</th><th scope="col">Acciones</th></tr></thead>
      <tbody>${items.map((u, i) => html`<tr data-i="${i}"><td class="celda-titulo font-medium text-slate-800">${u.Nombre}</td><td data-t="Usuario">${u.Usuario}</td><td data-t="Área">${u.Rol === 'ADMINMAESTRO' ? 'Todas' : areas.find((a) => a.ID === u.AreaID)?.Nombre || html`<span class="text-red-700">Sin asignar</span>`}</td><td data-t="Rol">${nombreRol(u.Rol)}</td>
        <td data-t="Descarga">${u.PuedeDescargar ? 'Sí' : 'No'}</td><td data-t="Estado"><span class="estado estado-${u.Activo ? 'activo' : 'archivado'}">${u.Activo ? 'Activo' : 'Inactivo'}</span></td>
        <td data-t="Alta">${fecha(u.FechaAlta)}</td><td data-t="Último acceso">${fechaHora(u.UltimoAcceso)}</td>
        <td class="celda-acciones"><button type="button" class="btn-icono" data-a="editar" title="Modificar" aria-label="Modificar ${u.Nombre}">${icono('pencil', 'h-4.5 w-4.5')}</button>
        ${u.ID !== actual.usuario.ID && html`<button type="button" class="btn-icono" data-a="estado" title="${u.Activo ? 'Desactivar' : 'Activar'}" aria-label="${u.Activo ? 'Desactivar' : 'Activar'} ${u.Nombre}">${icono(u.Activo ? 'user-x' : 'user-check', 'h-4.5 w-4.5')}</button>`}</td></tr>`)}</tbody></table>`);
  }
  function editar(u = {}) {
    const propio = u.ID === actual.usuario.ID;
    const d = formulario(u.ID ? 'Modificar usuario' : 'Nuevo usuario', html`
      <label class="campo">Nombre<input name="Nombre" required maxlength="80" value="${u.Nombre}"></label>
      ${!u.ID && html`<label class="campo">Usuario<input name="Usuario" required minlength="3" maxlength="40" autocomplete="off" autocapitalize="none"><small>No podrá modificarse después.</small></label>`}
      <label class="campo">Rol<select name="Rol" required>${roles.map((r) => html`<option value="${r}" ${r === (u.Rol || 'CONSULTA') ? 'selected' : ''}>${nombreRol(r)}</option>`)}</select><small data-maestro>Sólo puede ver documentos, de todas las áreas. No descarga ni modifica.</small></label>
      <label class="campo" data-area>Área<select name="AreaID"><option value="">Seleccione…</option>${areas.map((a) => html`<option value="${a.ID}" ${a.ID === u.AreaID ? 'selected' : ''}>${a.Nombre}</option>`)}</select>
        <small>Define qué documentos puede ver.</small></label>
      <label class="casilla" data-descarga><input type="checkbox" name="PuedeDescargar" ${u.PuedeDescargar ? 'checked' : ''}> Autorizar descarga de documentos</label>
      ${!propio && html`<label class="campo">${u.ID ? 'Nueva contraseña' : 'Contraseña'} ${u.ID && html`<span class="opcional">(dejar vacía para no cambiarla)</span>`}
        <input type="password" name="Password" ${u.ID ? '' : 'required'} minlength="10" maxlength="128" autocomplete="new-password"><small>Mínimo 10 caracteres, con letras y números.</small></label>`}`,
    async (v) => { await api(u.ID ? 'actualizarUsuario' : 'crearUsuario', { ...v, ID: u.ID }); avisar('Usuario guardado.'); listar(); });
    const rol = $('[name=Rol]', d), ver = () => {
      const maestro = rol.value === 'ADMINMAESTRO';
      $('[data-descarga]', d).hidden = rol.value !== 'CONSULTA';
      $('[data-area]', d).hidden = maestro;
      $('[name=AreaID]', d).required = !maestro;
      $('[data-maestro]', d).hidden = !maestro;
    };
    rol.onchange = ver;
    ver();
  }
  $('#u-nuevo', raiz).onclick = () => editar();
  zona.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-a]');
    if (!b) return;
    const u = items[b.closest('tr').dataset.i];
    if (b.dataset.a === 'editar') { editar(u); return; }
    if (u.Activo && !await confirmar('Desactivar usuario', `${u.Nombre} no podrá ingresar y se cerrarán sus sesiones.`, 'Desactivar', true)) return;
    b.disabled = true;
    try { await api('cambiarEstadoUsuario', { ID: u.ID, Activo: !u.Activo }); avisar('Estado actualizado.'); listar(); } catch (x) { avisar(x.message, 'error'); b.disabled = false; }
  });
  await listar();
}
