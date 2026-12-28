/** Utilidades compartidas: HTML seguro, formatos, avisos y diálogos. */

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESCAPES[c]);

class Crudo { constructor(t) { this.t = t; } toString() { return this.t; } }
/** Plantilla que escapa todo valor interpolado, salvo otros html`…` anidados. */
export function html(partes, ...valores) {
  const v = (x) => x instanceof Crudo ? x.t : Array.isArray(x) ? x.map(v).join('') : x === false || x == null ? '' : esc(x);
  return new Crudo(partes.reduce((s, p, i) => s + v(valores[i - 1]) + p));
}
export function pintar(el, contenido) {
  el.innerHTML = contenido instanceof Crudo ? contenido.t : esc(contenido);
  iconos(el);
}
export const icono = (nombre, clase = 'h-4 w-4') => html`<i data-lucide="${nombre}" class="${clase}" aria-hidden="true"></i>`;
export function iconos(raiz = document) {
  window.lucide.createIcons({ icons: window.lucide.icons, root: raiz, attrs: { 'stroke-width': 1.75 } });
}

export const $ = (sel, raiz = document) => raiz.querySelector(sel);
export const $$ = (sel, raiz = document) => [...raiz.querySelectorAll(sel)];

/* ---------- Formatos ---------- */
export function tamanio(b) {
  if (b < 1024) return b + ' B';
  const u = ['KB', 'MB', 'GB', 'TB'];
  let i = -1;
  do { b /= 1024; i++; } while (b >= 1024 && i < u.length - 1);
  return b.toLocaleString('es-AR', { maximumFractionDigits: b < 10 ? 1 : 0 }) + ' ' + u[i];
}
export const fecha = (iso) => {
  if (!iso) return '—';
  // AAAA-MM-DD es un día sin hora: no debe correrse por la zona horaria.
  const d = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(iso + 'T12:00:00') : new Date(iso);
  return isNaN(d) ? '—' : d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' });
};
export const fechaHora = (iso) => {
  const d = new Date(iso);
  return !iso || isNaN(d) ? '—' : fecha(iso) + ' ' + d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });
};
export const numero = (n) => Number(n).toLocaleString('es-AR');

const ICONO_FORMATO = { pdf: 'file-text', doc: 'file-type', docx: 'file-type', xls: 'file-spreadsheet', xlsx: 'file-spreadsheet' };
export const insigniaFormato = (ext) =>
  html`<span class="formato formato-${ext}">${icono(ICONO_FORMATO[ext] || 'file', 'h-3.5 w-3.5')}${String(ext).toUpperCase()}</span>`;
export const insigniaEstado = (e) => html`<span class="estado estado-${String(e).toLowerCase()}">${e}</span>`;

const ACCIONES = {
  LOGIN: 'Inicio de sesión', LOGIN_FALLIDO: 'Ingreso fallido', LOGOUT: 'Cierre de sesión', CARGA: 'Carga de documento',
  MODIFICACION: 'Modificación de metadatos', VISUALIZACION: 'Visualización', DESCARGA: 'Descarga', ARCHIVO: 'Archivo',
  RESTAURACION: 'Restauración', ELIMINACION: 'Eliminación', ELIMINACION_DEFINITIVA: 'Eliminación definitiva',
  CAMBIO_PASSWORD: 'Cambio de contraseña', USUARIO_CREADO: 'Usuario creado', USUARIO_MODIFICADO: 'Usuario modificado',
  USUARIO_ACTIVADO: 'Usuario activado', USUARIO_DESACTIVADO: 'Usuario desactivado', AREA_CREADA: 'Área creada',
  AREA_MODIFICADA: 'Área modificada', AREA_ELIMINADA: 'Área eliminada', CONFIGURACION: 'Configuración', RESTRICCION: 'Restricción de acceso',
  VISTA_PREVIA_FALLIDA: 'Vista previa fallida'
};
export const nombreAccion = (a) => ACCIONES[a] || a;

export const nombreRol = (r) => ({ ADMINISTRADOR: 'Administrador', OPERADOR: 'Operador', CONSULTA: 'Consulta', ADMINMAESTRO: 'Admin maestro' }[r] || r);

/* ---------- Estados de pantalla ---------- */
export const cargando = (t = 'Cargando…') => html`<div class="vacio"><span class="giro"></span><p>${t}</p></div>`;
export const vacio = (t, ic = 'inbox') => html`<div class="vacio">${icono(ic, 'h-8 w-8')}<p>${t}</p></div>`;
/** Muestra un error con botón para reintentar. */
export function fallo(el, error, reintentar) {
  pintar(el, html`<div class="vacio" role="alert">${icono('triangle-alert', 'h-8 w-8')}<p>${error.message}</p>
    <button type="button" class="btn">${icono('rotate-cw')}Reintentar</button></div>`);
  $('button', el).onclick = reintentar;
}

export function avisar(texto, tipo = 'ok') {
  let caja = $('#avisos');
  if (!caja) {
    caja = document.createElement('div');
    caja.id = 'avisos';
    caja.setAttribute('role', 'status');
    caja.popover = 'manual';
    document.body.append(caja);
  }
  // Reabrirlo lo coloca por encima de cualquier diálogo abierto.
  try { caja.hidePopover(); } catch { /* ya estaba cerrado */ }
  try { caja.showPopover(); } catch { /* navegador sin popover: queda como capa fija */ }
  const n = document.createElement('div');
  n.className = 'aviso aviso-' + tipo;
  pintar(n, html`${icono(tipo === 'ok' ? 'circle-check' : tipo === 'error' ? 'circle-alert' : 'info', 'h-5 w-5 shrink-0')}<span>${texto}</span>`);
  caja.append(n);
  setTimeout(() => n.remove(), tipo === 'ok' ? 4000 : 8000);
}

/** Deshabilita un botón mientras dura la tarea, para evitar envíos dobles. */
export async function ocupado(boton, tarea) {
  if (boton.disabled) return;
  boton.disabled = true;
  boton.classList.add('ocupado');
  try { return await tarea(); } finally { boton.disabled = false; boton.classList.remove('ocupado'); }
}

/* ---------- Diálogos ---------- */
export function dialogo(titulo, cuerpo, clase = '') {
  const d = document.createElement('dialog');
  d.className = 'dialogo ' + clase;
  pintar(d, html`<header><h2>${titulo}</h2><button type="button" class="btn-icono" data-cerrar aria-label="Cerrar">${icono('x', 'h-5 w-5')}</button></header>
    <div class="dialogo-cuerpo">${cuerpo}</div>`);
  document.body.append(d);
  d.addEventListener('close', () => d.remove());
  d.addEventListener('click', (e) => { if (e.target.closest('[data-cerrar]')) d.close(); });
  d.showModal();
  return d;
}

export function confirmar(titulo, texto, boton = 'Confirmar', peligro = false) {
  return new Promise((resolver) => {
    const d = dialogo(titulo, html`<p class="text-slate-600">${texto}</p><footer>
      <button type="button" class="btn" data-cerrar>Cancelar</button>
      <button type="button" class="btn ${peligro ? 'btn-peligro' : 'btn-principal'}" data-si>${boton}</button></footer>`);
    let si = false;
    $('[data-si]', d).onclick = () => { si = true; d.close(); };
    d.addEventListener('close', () => resolver(si));
  });
}

/** Diálogo con formulario: `guardar(datos)` puede lanzar un error, que se muestra sin cerrar. */
export function formulario(titulo, campos, guardar, boton = 'Guardar') {
  const d = dialogo(titulo, html`<form class="grid gap-4">${campos}<p class="error-form" role="alert" hidden></p>
    <footer><button type="button" class="btn" data-cerrar>Cancelar</button><button class="btn btn-principal">${boton}</button></footer></form>`);
  const f = $('form', d), err = $('.error-form', d);
  f.addEventListener('submit', (e) => {
    e.preventDefault();
    err.hidden = true;
    ocupado(e.submitter || $('.btn-principal', f), async () => {
      try { await guardar(leerForm(f)); d.close(); } catch (x) { err.textContent = x.message; err.hidden = false; }
    });
  });
  return d;
}
export function leerForm(f) {
  const o = Object.fromEntries(new FormData(f));
  $$('input[type=checkbox]', f).forEach((c) => { o[c.name] = c.checked; });
  return o;
}

/** Botones de paginación. */
export function paginador(el, r, ir) {
  if (!r.total) { el.replaceChildren(); return; }
  const a = (r.pagina - 1) * r.tamanioPagina + 1;
  pintar(el, html`<span>${numero(a)}–${numero(a + r.items.length - 1)} de ${numero(r.total)}</span>
    <div class="flex items-center gap-2"><button type="button" class="btn-icono" aria-label="Página anterior" ${r.pagina === 1 ? 'disabled' : ''}>${icono('chevron-left', 'h-5 w-5')}</button>
    <span>Página ${r.pagina} de ${r.paginas}</span>
    <button type="button" class="btn-icono" aria-label="Página siguiente" ${r.pagina === r.paginas ? 'disabled' : ''}>${icono('chevron-right', 'h-5 w-5')}</button></div>`);
  const [ant, sig] = $$('button', el);
  ant.onclick = () => ir(r.pagina - 1);
  sig.onclick = () => ir(r.pagina + 1);
}

/** Aplica nombre, logo y colores configurados. Los valores ya fueron validados en el servidor. */
export function aplicarMarca(c) {
  const e = document.documentElement.style;
  const texto = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => { const x = parseInt(hex.substr(i, 2), 16) / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.35 ? '#0f172a' : '#ffffff';
  };
  e.setProperty('--principal', c.ColorPrincipal);
  e.setProperty('--secundario', c.ColorSecundario);
  e.setProperty('--sobre-principal', texto(c.ColorPrincipal));
  $$('[data-sistema]').forEach((x) => { x.textContent = c.NombreSistema; });
  if (c.LogoURL) $$('[data-logo]').forEach((x) => { x.src = c.LogoURL; });
}
