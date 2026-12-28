/** Restricciones que Coordinación aplica a Criminológica y Consejo. */
import { api } from './api.js';
import { $, $$, avisar, cargando, fallo, html, ocupado, pintar, vacio } from './utils.js';

export async function iniciar(raiz) {
  const zona = $('#ac-lista', raiz);
  async function listar() {
    pintar(zona, cargando());
    let r;
    try { r = await api('obtenerAccesos'); } catch (e) { fallo(zona, e, listar); return; }
    if (!r.restringibles.length) { pintar(zona, vacio('No hay áreas con acceso general para restringir.')); return; }
    pintar(zona, html`<div class="grid gap-6 lg:grid-cols-2">${r.restringibles.map((x) => html`<form class="tarjeta" data-id="${x.ID}">
      <h2 class="tarjeta-titulo">${x.Nombre} puede ver</h2>
      <div class="grid gap-3 p-5">${r.areas.map((a) => html`<label class="casilla"><input type="checkbox" value="${a.ID}" ${x.Ocultas.includes(a.ID) ? '' : 'checked'} ${a.ID === x.ID ? 'disabled' : ''}>
        ${a.Nombre}${a.ID === x.ID && html` <span class="opcional">(área propia)</span>`}</label>`)}
      <button class="btn btn-principal mt-2 justify-self-end">Guardar</button></div></form>`)}</div>`);
    $$('form', zona).forEach((f) => f.addEventListener('submit', (e) => {
      e.preventDefault();
      ocupado($('button', f), async () => {
        try {
          await api('actualizarAccesos', { AreaID: f.dataset.id, Ocultas: $$('input:not(:checked):not(:disabled)', f).map((c) => c.value) });
          avisar('Restricciones guardadas. Ya están vigentes.');
        } catch (x) { avisar(x.message, 'error'); }
      });
    }));
  }
  await listar();
}
