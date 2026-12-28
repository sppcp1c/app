/** Panel principal. */
import { api } from './api.js';
import { actual } from './auth.js';
import { abrirVisor } from './visor.js';
import { $, cargando, fallo, fecha, fechaHora, html, icono, insigniaFormato, nombreAccion, numero, pintar, tamanio, vacio } from './utils.js';

export async function iniciar(raiz) {
  if (!actual.permisos.cargar) $('[data-cargar]', raiz).remove();
  $('[data-sin-area]', raiz).hidden = !actual.permisos.sinArea;
  resumen(raiz);
  graficos(raiz);
}

async function resumen(raiz) {
  const zona = $('#d-resumen', raiz);
  pintar(zona, cargando());
  try {
    const d = await api('obtenerDashboard');
    const dato = (ic, etiqueta, valor) => html`<div class="tarjeta p-5"><div class="flex items-center justify-between text-slate-500">
      <span class="text-sm">${etiqueta}</span>${icono(ic, 'h-5 w-5')}</div><p class="mt-2 text-3xl font-semibold text-slate-900">${valor}</p></div>`;
    pintar(zona, html`
      <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        ${dato('files', 'Documentos almacenados', numero(d.totalDocumentos))}
        ${dato('calendar-plus', 'Incorporados en ' + d.anio, numero(d.documentosAnio))}
        ${dato('folder-tree', 'Áreas a su alcance', numero(d.areas))}
        ${dato('hard-drive', 'Espacio utilizado', tamanio(d.bytes))}
      </div>
      <div class="mt-6 grid gap-6 xl:grid-cols-3">
        <section class="tarjeta xl:col-span-2"><h2 class="tarjeta-titulo">Últimos documentos cargados</h2>
          ${d.ultimos.length ? html`<ul class="lista">${d.ultimos.map((x, i) => html`<li><button type="button" class="fila" data-i="${i}">
            ${insigniaFormato(x.Extension)}<span class="min-w-0 flex-1 text-left"><b class="block truncate font-medium text-slate-800">${x.Titulo}</b>
            <small class="text-slate-500">${x.AreaNombre} · ${x.Anio}</small></span><small class="text-slate-500">${fecha(x.FechaCarga)}</small></button></li>`)}</ul>`
          : vacio('Todavía no hay documentos cargados.')}</section>
        <section class="tarjeta"><h2 class="tarjeta-titulo">${actual.permisos.administrar ? 'Actividad reciente' : 'Mi actividad reciente'}</h2>
          <ul class="lista">${d.actividad.map((a) => html`<li class="px-5 py-3 text-sm"><p class="text-slate-800">${nombreAccion(a.Accion)}</p>
            ${a.Titulo && html`<p class="truncate text-slate-600">${a.Titulo}</p>`}<small class="text-slate-500">${a.Usuario || 'Sin identificar'} · ${fechaHora(a.Fecha)}</small></li>`)}</ul></section>
      </div>`);
    zona.onclick = (e) => { const b = e.target.closest('[data-i]'); if (b) abrirVisor(d.ultimos[b.dataset.i]); };
  } catch (e) { fallo(zona, e, () => resumen(raiz)); }
}

async function graficos(raiz) {
  const zona = $('#d-graficos', raiz);
  pintar(zona, cargando());
  try {
    const s = await api('obtenerEstadisticas');
    pintar(zona, html`<div class="grid gap-6 lg:grid-cols-3">
      ${barras('Documentos por año', s.porAnio.slice(-10))}
      ${barras('Documentos por área', s.porArea)}
      ${barras('Documentos por formato', s.porFormato.map((x) => ({ ...x, etiqueta: x.etiqueta.toUpperCase() })))}</div>`);
  } catch (e) { fallo(zona, e, () => graficos(raiz)); }
}

/** Barras horizontales de una sola serie. El valor va escrito junto a cada barra. */
function barras(titulo, datos) {
  const max = Math.max(...datos.map((d) => d.valor), 1), total = datos.reduce((s, d) => s + d.valor, 0);
  return html`<section class="tarjeta"><h2 class="tarjeta-titulo">${titulo}</h2>
    ${datos.length ? html`<table class="grafico"><caption class="sr-only">${titulo}</caption><tbody>${datos.map((d) => html`
      <tr title="${d.etiqueta}: ${numero(d.valor)} (${Math.round(d.valor * 100 / total)} %)"><th scope="row">${d.etiqueta}</th>
      <td class="pista"><span class="barra" style="width:${d.valor * 100 / max}%"></span></td><td class="valor">${numero(d.valor)}</td></tr>`)}</tbody></table>`
    : vacio('Sin datos.')}</section>`;
}
