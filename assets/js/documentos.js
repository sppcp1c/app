/** Repositorio: listado, acciones y edición de metadatos. */
import { api, traerArchivo } from './api.js';
import { actual } from './auth.js';
import { crearBuscador } from './buscador.js';
import { abrirVisor } from './visor.js';
import { $, $$, avisar, cargando, confirmar, fallo, fecha, formulario, html, icono, insigniaEstado, insigniaFormato, ocupado, paginador, pintar, tamanio, vacio } from './utils.js';

export async function iniciar(raiz, params) {
  const { items: areas } = await api('listarAreas');
  const e = { pagina: 1, orden: 'FechaCarga', ascendente: false };
  const zona = $('#r-lista', raiz), pie = $('#r-paginas', raiz), info = $('#r-info', raiz);
  let docs = [], control;

  const buscador = crearBuscador($('#r-filtros', raiz), {
    areas: areas.filter((a) => a.Accesible), admin: actual.permisos.administrar, inicial: { texto: params.get('texto') },
    alCambiar: () => { e.pagina = 1; listar(); }
  });

  async function listar() {
    control?.abort();
    const mio = control = new AbortController();
    const f = buscador.valores();
    if (docs.length) zona.classList.add('atenuado'); else pintar(zona, cargando());
    try {
      const r = await api(f.texto ? 'buscarDocumentos' : 'listarDocumentos', { ...f, ...e, tamanioPagina: 20 }, { signal: mio.signal });
      if (mio !== control) return;
      docs = r.items;
      e.pagina = r.pagina;
      buscador.cargarOpciones(r.filtros);
      info.textContent = r.aviso;
      info.hidden = !r.aviso;
      dibujar();
      paginador(pie, r, (n) => { e.pagina = n; listar(); });
    } catch (x) {
      if (x.name !== 'AbortError') { docs = []; pie.replaceChildren(); fallo(zona, x, listar); }
    } finally { if (mio === control) zona.classList.remove('atenuado'); }
  }

  function dibujar() {
    if (!docs.length) { pintar(zona, vacio('No se encontraron documentos con esos criterios.', 'search-x')); return; }
    const col = (campo, t) => html`<th scope="col" ${e.orden === campo ? html`aria-sort="${e.ascendente ? 'ascending' : 'descending'}"` : ''}>
      <button type="button" data-orden="${campo}">${t}${e.orden === campo && icono(e.ascendente ? 'arrow-up' : 'arrow-down', 'h-3.5 w-3.5')}</button></th>`;
    pintar(zona, html`<table class="tabla tabla-docs"><thead><tr>${col('Anio', 'Año')}${col('FechaCarga', 'Carga')}${col('AreaNombre', 'Área')}
      ${col('Titulo', 'Título')}<th scope="col">Descripción</th>${col('Extension', 'Formato')}${col('TamanioBytes', 'Tamaño')}${col('SubidoPor', 'Usuario')}<th scope="col">Acciones</th></tr></thead>
      <tbody>${docs.map((d, i) => html`<tr data-i="${i}">
        <td data-t="Año">${d.Anio}</td><td data-t="Carga">${fecha(d.FechaCarga)}</td><td data-t="Área">${d.AreaNombre}</td>
        <td class="celda-titulo"><button type="button" class="enlace" data-a="ver">${d.Titulo}</button>
          ${d.Estado !== 'Activo' && insigniaEstado(d.Estado)}${d.enContenido && html`<small class="nota">Coincide en el contenido</small>`}</td>
        <td data-t="Descripción"><span class="recorte" title="${d.DescripcionCorta}">${d.DescripcionCorta}</span></td>
        <td data-t="Formato">${insigniaFormato(d.Extension)}</td><td data-t="Tamaño">${tamanio(d.TamanioBytes)}</td><td data-t="Usuario">${d.SubidoPorNombre}</td>
        <td class="celda-acciones">${acciones(d)}</td></tr>`)}</tbody></table>`);
  }

  zona.addEventListener('click', (ev) => {
    const o = ev.target.closest('[data-orden]');
    if (o) {
      const c = o.dataset.orden;
      e.ascendente = e.orden === c ? !e.ascendente : ['Titulo', 'AreaNombre', 'SubidoPor', 'Extension'].includes(c);
      e.orden = c;
      e.pagina = 1;
      listar();
      return;
    }
    const fila = ev.target.closest('tr[data-i]');
    if (!fila) return;
    const d = docs[fila.dataset.i], b = ev.target.closest('[data-a]');
    if (b) ejecutar(b.dataset.a, d, b, listar, areas);
    else if (!getSelection().toString()) abrirVisor(d);
  });
  await listar();
}

function acciones(d) {
  const b = (a, ic, t, clase = '') => html`<button type="button" class="btn-icono ${clase}" data-a="${a}" title="${t}" aria-label="${t}: ${d.Titulo}">${icono(ic, 'h-4.5 w-4.5')}</button>`;
  const papelera = d.Estado === 'Eliminado';
  return html`${b('ver', 'eye', 'Visualizar')}${d.puede.descargar && b('descargar', 'download', 'Descargar')}${d.puede.editar && b('editar', 'pencil', 'Editar metadatos')}
    ${d.puede.archivar && (d.Estado === 'Archivado' ? b('restaurar', 'archive-restore', 'Desarchivar') : b('archivar', 'archive', 'Archivar'))}
    ${papelera && d.puede.eliminar && b('restaurar', 'undo-2', 'Restaurar')}
    ${d.puede.eliminar && b(papelera ? 'definitivo' : 'eliminar', papelera ? 'trash' : 'trash-2', papelera ? 'Eliminar definitivamente' : 'Eliminar', 'peligro')}`;
}

async function ejecutar(accion, d, boton, refrescar, areas) {
  if (accion === 'ver') return abrirVisor(d);
  if (accion === 'editar') return editar(d, areas, refrescar);
  if (accion === 'descargar') return descargar(d, boton);
  const op = {
    archivar: ['archivarDocumento', { archivar: true }, 'Documento archivado.'],
    restaurar: ['archivarDocumento', { archivar: false }, 'Documento restaurado.'],
    eliminar: ['eliminarDocumento', {}, 'Documento enviado a la papelera.', 'Eliminar documento', `«${d.Titulo}» pasará a la papelera. Un administrador podrá restaurarlo.`],
    definitivo: ['eliminarDocumento', { definitivo: true }, 'Documento eliminado definitivamente.', 'Eliminar definitivamente',
      `Se borrará el registro de «${d.Titulo}» y ya no podrá restaurarse desde el sistema. El archivo quedará 30 días en la papelera de Google Drive.`]
  }[accion];
  if (op[3] && !await confirmar(op[3], op[4], 'Eliminar', true)) return;
  ocupado(boton, async () => {
    try { await api(op[0], { ID: d.ID, ...op[1] }); avisar(op[2]); refrescar(); } catch (e) { avisar(e.message, 'error'); }
  });
}

/** Descarga el original a través del backend. */
export function descargar(d, boton) {
  return ocupado(boton, async () => {
    try {
      if (d.TamanioBytes > 6 * 1048576) avisar('Preparando la descarga de ' + tamanio(d.TamanioBytes) + '…', 'info');
      const r = await traerArchivo('descargarDocumento', d.ID);
      const url = URL.createObjectURL(new Blob([r.bytes], { type: r.mime }));
      const a = Object.assign(document.createElement('a'), { href: url, download: r.nombre });
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e) { avisar(e.message, 'error'); }
  });
}

/** Años seleccionables al cargar o editar: del próximo hacia atrás, más el valor actual si es anterior. */
export function opcionesAnio(valor) {
  const y = new Date().getFullYear(), l = [];
  for (let a = y + 1; a >= y - 40; a--) l.push(a);
  if (valor && !l.includes(valor)) l.push(valor);
  return html`${l.map((a) => html`<option ${a === (valor || y) ? 'selected' : ''}>${a}</option>`)}`;
}

function editar(d, areas, refrescar) {
  formulario('Editar metadatos', html`
    <div class="grid gap-4 sm:grid-cols-2">
      <label class="campo">Año<select name="Anio" required>${opcionesAnio(d.Anio)}</select></label>
      <label class="campo">Área<select name="AreaID" required>${areas.filter((a) => (a.Activo && a.PuedeCargar) || a.ID === d.AreaID)
    .map((a) => html`<option value="${a.ID}" ${a.ID === d.AreaID ? 'selected' : ''}>${a.Nombre}</option>`)}</select></label></div>
    <label class="campo">Título<input name="Titulo" required maxlength="200" value="${d.Titulo}"></label>
    <label class="campo">Descripción corta<textarea name="DescripcionCorta" required maxlength="500" rows="3">${d.DescripcionCorta}</textarea></label>
    <label class="campo">Palabras clave <span class="opcional">(opcional)</span><input name="PalabrasClave" maxlength="300" value="${d.PalabrasClave}"></label>
    <label class="campo">Fecha del documento <span class="opcional">(opcional)</span><input type="date" name="FechaDocumento" value="${d.FechaDocumento}"></label>`,
  async (v) => {
    await api('actualizarDocumento', { ...v, ID: d.ID });
    avisar('Cambios guardados.');
    refrescar();
  });
}
