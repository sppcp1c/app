/** Registro de auditoría. */
import { api } from './api.js';
import { $, cargando, fallo, fechaHora, html, nombreAccion, paginador, pintar, vacio } from './utils.js';

export async function iniciar(raiz) {
  const f = $('#au-filtros', raiz), zona = $('#au-lista', raiz), pie = $('#au-paginas', raiz);
  let pagina = 1, turno = 0;
  async function listar() {
    const mio = ++turno;
    pintar(zona, cargando());
    let r;
    try { r = await api('listarAuditoria', { ...Object.fromEntries(new FormData(f)), pagina, tamanioPagina: 25 }); } catch (e) { if (mio === turno) { pie.replaceChildren(); fallo(zona, e, listar); } return; }
    if (mio !== turno) return;
    const previa = f.accion.value;
    pintar(f.accion, html`<option value="">Todas</option>${r.acciones.map((a) => html`<option value="${a}">${nombreAccion(a)}</option>`)}`);
    f.accion.value = previa;
    pintar(zona, r.items.length ? html`<table class="tabla"><thead><tr><th scope="col">Fecha</th><th scope="col">Usuario</th><th scope="col">Acción</th><th scope="col">Documento</th><th scope="col">Detalle</th></tr></thead>
      <tbody>${r.items.map((x) => html`<tr><td data-t="Fecha" class="whitespace-nowrap">${fechaHora(x.Fecha)}</td><td data-t="Usuario">${x.Usuario || '—'}</td><td data-t="Acción">${nombreAccion(x.Accion)}</td>
        <td data-t="Documento">${x.DocumentoID ? html`<span title="ID ${x.DocumentoID}">${x.DocumentoTitulo || x.DocumentoID}</span>` : '—'}</td><td data-t="Detalle" class="break-words">${x.Detalle}</td></tr>`)}</tbody></table>`
      : vacio('No hay registros con esos criterios.'));
    paginador(pie, r, (n) => { pagina = n; listar(); });
  }
  f.addEventListener('submit', (e) => e.preventDefault());
  f.addEventListener('change', () => { pagina = 1; listar(); });
  $('[data-limpiar]', f).onclick = () => { f.reset(); pagina = 1; listar(); };
  await listar();
}
