/** Administración de áreas. */
import { api } from './api.js';
import { $, avisar, cargando, confirmar, fallo, formulario, html, icono, numero, pintar } from './utils.js';

export async function iniciar(raiz) {
  const zona = $('#a-lista', raiz);
  let items = [];
  async function listar() {
    pintar(zona, cargando());
    try { ({ items } = await api('listarAreas')); } catch (e) { fallo(zona, e, listar); return; }
    pintar(zona, html`<table class="tabla"><thead><tr><th scope="col">Orden</th><th scope="col">Área</th><th scope="col">Descripción</th><th scope="col">Documentos</th><th scope="col">Estado</th><th scope="col">Acciones</th></tr></thead>
      <tbody>${items.map((a, i) => html`<tr data-i="${i}"><td data-t="Orden">${a.Orden}</td><td class="celda-titulo font-medium text-slate-800">${a.Nombre}</td><td data-t="Descripción">${a.Descripcion || '—'}</td>
        <td data-t="Documentos">${a.Documentos === null ? html`<span title="Su área no tiene acceso a estos documentos">—</span>` : numero(a.Documentos)}</td><td data-t="Estado"><span class="estado estado-${a.Activo ? 'activo' : 'archivado'}">${a.Activo ? 'Activa' : 'Inactiva'}</span></td>
        <td class="celda-acciones"><button type="button" class="btn-icono" data-a="editar" title="Modificar" aria-label="Modificar ${a.Nombre}">${icono('pencil', 'h-4.5 w-4.5')}</button>
        <button type="button" class="btn-icono" data-a="estado" title="${a.Activo ? 'Desactivar' : 'Activar'}" aria-label="${a.Activo ? 'Desactivar' : 'Activar'} ${a.Nombre}">${icono(a.Activo ? 'toggle-right' : 'toggle-left', 'h-4.5 w-4.5')}</button>
        ${a.Documentos === 0 && !a.Perfil && html`<button type="button" class="btn-icono peligro" data-a="eliminar" title="Eliminar" aria-label="Eliminar ${a.Nombre}">${icono('trash-2', 'h-4.5 w-4.5')}</button>`}</td></tr>`)}</tbody></table>`);
  }
  const editar = (a = { Activo: true }) => formulario(a.ID ? 'Modificar área' : 'Nueva área', html`
    <label class="campo">Nombre<input name="Nombre" required maxlength="60" value="${a.Nombre}"></label>
    <label class="campo">Descripción <span class="opcional">(opcional)</span><textarea name="Descripcion" maxlength="300" rows="2">${a.Descripcion}</textarea></label>
    <label class="campo">Orden <span class="opcional">(opcional)</span><input type="number" name="Orden" min="1" max="999" value="${a.Orden}"></label>
    <label class="casilla"><input type="checkbox" name="Activo" ${a.Activo ? 'checked' : ''}> Área activa (admite documentos nuevos)</label>`,
  async (d) => { await api(a.ID ? 'actualizarArea' : 'crearArea', { ...d, ID: a.ID }); avisar('Área guardada.'); listar(); });

  $('#a-nueva', raiz).onclick = () => editar();
  zona.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-a]');
    if (!b) return;
    const a = items[b.closest('tr').dataset.i];
    if (b.dataset.a === 'editar') { editar(a); return; }
    if (b.dataset.a === 'eliminar' && !await confirmar('Eliminar área', `Se eliminará el área «${a.Nombre}», que no tiene documentos.`, 'Eliminar', true)) return;
    b.disabled = true;
    try {
      if (b.dataset.a === 'eliminar') await api('eliminarArea', { ID: a.ID });
      else await api('actualizarArea', { ...a, Activo: !a.Activo });
      avisar(b.dataset.a === 'eliminar' ? 'Área eliminada.' : 'Estado actualizado.');
      listar();
    } catch (x) { avisar(x.message, 'error'); b.disabled = false; }
  });
  await listar();
}
