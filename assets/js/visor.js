/** Visor de documentos: PDF.js, Mammoth.js y SheetJS. */
import { api, traerArchivo } from './api.js';
import { descargar } from './documentos.js';
import { $, $$, cargando, fecha, fechaHora, html, icono, insigniaEstado, insigniaFormato, pintar, tamanio } from './utils.js';

const VENDOR = new URL('../vendor/', import.meta.url).href;
const scripts = {};
function script(nombre) {
  return scripts[nombre] ??= new Promise((ok, mal) => {
    const s = Object.assign(document.createElement('script'), { src: VENDOR + nombre, onload: ok });
    s.onerror = () => { delete scripts[nombre]; mal(new Error('No se pudo cargar el visor.')); };
    document.head.append(s);
  });
}

export function abrirVisor(d) {
  const dato = (t, v) => v && html`<div><dt>${t}</dt><dd>${v}</dd></div>`;
  const v = document.createElement('dialog');
  v.className = 'visor';
  v.setAttribute('aria-label', 'Visor: ' + d.Titulo);
  pintar(v, html`
    <aside class="visor-datos"><div>${insigniaFormato(d.Extension)} ${d.Estado !== 'Activo' && insigniaEstado(d.Estado)}</div>
      <h2>${d.Titulo}</h2>
      <dl>${dato('Área', d.AreaNombre)}${dato('Año', String(d.Anio))}${dato('Fecha del documento', d.FechaDocumento && fecha(d.FechaDocumento))}
        ${dato('Fecha de carga', fechaHora(d.FechaCarga))}${dato('Descripción', d.DescripcionCorta)}${dato('Palabras clave', d.PalabrasClave)}
        ${dato('Archivo', d.NombreOriginal)}${dato('Tamaño', tamanio(d.TamanioBytes))}${dato('Cargado por', d.SubidoPorNombre)}</dl></aside>
    <section class="visor-panel"><header class="visor-barra"><div data-controles class="visor-controles"></div>
      ${d.puede.descargar && html`<button type="button" class="btn" data-descargar title="Descargar">${icono('download')}<span>Descargar</span></button>`}
      <button type="button" class="btn" data-completa title="Pantalla completa">${icono('maximize')}<span>Pantalla completa</span></button>
      <button type="button" class="btn-icono" data-cerrar aria-label="Cerrar visor">${icono('x', 'h-5 w-5')}</button></header>
      <div class="visor-hoja" data-hoja tabindex="0"></div></section>`);
  document.body.append(v);
  const control = new AbortController(), limpiezas = [];
  v.addEventListener('close', () => { control.abort(); limpiezas.forEach((f) => f()); v.remove(); });
  $('[data-cerrar]', v).onclick = () => v.close();
  if (d.puede.descargar) $('[data-descargar]', v).onclick = (e) => descargar(d, e.currentTarget);
  $('[data-completa]', v).onclick = () => (document.fullscreenElement ? document.exitFullscreen() : $('.visor-panel', v).requestFullscreen()).catch(() => {});
  v.showModal();
  mostrar(d, v, control.signal, limpiezas);
}

async function mostrar(d, v, signal, limpiezas) {
  const hoja = $('[data-hoja]', v), controles = $('[data-controles]', v);
  /** Nunca se simula una vista previa: si no se pudo procesar, se dice por qué. */
  const sinVista = (motivo) => {
    if (signal.aborted) return;
    controles.replaceChildren();
    pintar(hoja, html`<div class="vacio" role="alert">${icono('file-x', 'h-10 w-10')}<p>${motivo}</p>
      <p class="text-sm">${d.puede.descargar ? 'Puede descargar el archivo original para abrirlo en su equipo.' : 'Solicite el archivo a un administrador.'}</p></div>`);
  };
  pintar(hoja, cargando('Abriendo documento…'));
  let r;
  try {
    r = await traerArchivo('visualizarDocumento', d.ID, { signal, progreso: (p) => {
      const t = $('.vacio p', hoja);
      if (t && p < 1) t.textContent = `Abriendo documento… ${Math.round(p * 100)} %`;
    } });
  } catch (e) { sinVista(e.message); return; }
  if (!r.vistaPrevia) { sinVista(r.motivo); return; }
  try {
    const visor = { pdf: verPdf, docx: verDocx, xlsx: verLibro, xls: verLibro }[r.formato];
    await visor(r.bytes, hoja, controles, limpiezas, signal);
    if (r.convertido && !signal.aborted) controles.insertAdjacentHTML('beforeend', '<small class="nota">Versión convertida del DOC original</small>');
  } catch (e) {
    if (signal.aborted) return;
    sinVista(e.name === 'PasswordException' ? 'El PDF está protegido con contraseña y no puede mostrarse aquí.' : 'No fue posible mostrar este archivo: puede estar dañado o usar funciones no compatibles.');
    api('registrarAccion', { accion: 'VISTA_PREVIA_FALLIDA', documentoId: d.ID, detalle: String(e.message).slice(0, 300) }).catch(() => {});
  }
}

/* ---------- PDF ---------- */
async function verPdf(bytes, hoja, controles, limpiezas, signal) {
  const pdfjs = await import('../vendor/pdfjs/pdf.min.js');
  pdfjs.GlobalWorkerOptions.workerSrc = VENDOR + 'pdfjs/pdf.worker.min.js';
  const tarea = pdfjs.getDocument({
    data: bytes, isEvalSupported: false, enableXfa: false, standardFontDataUrl: VENDOR + 'pdfjs/standard_fonts/',
    cMapUrl: VENDOR + 'pdfjs/cmaps/', wasmUrl: VENDOR + 'pdfjs/wasm/', iccUrl: VENDOR + 'pdfjs/iccs/'
  });
  limpiezas.push(() => tarea.destroy());
  const pdf = await tarea.promise;
  if (signal.aborted) return;
  let pagina = 1, modo = 'ancho', escala = 1, turno = 0, dibujo;

  const b = (a, ic, t) => html`<button type="button" class="btn-icono" data-p="${a}" title="${t}" aria-label="${t}">${icono(ic, 'h-4.5 w-4.5')}</button>`;
  pintar(controles, html`${b('ant', 'chevron-left', 'Página anterior')}<label class="visor-pagina"><input type="number" min="1" max="${pdf.numPages}" value="1" aria-label="Número de página"> / ${pdf.numPages}</label>
    ${b('sig', 'chevron-right', 'Página siguiente')}<span class="separador"></span>${b('menos', 'zoom-out', 'Alejar')}<output data-zoom></output>${b('mas', 'zoom-in', 'Acercar')}
    ${b('ancho', 'move-horizontal', 'Ajustar al ancho')}${b('pagina', 'scan', 'Ajustar a la página')}`);
  const lienzo = document.createElement('canvas');
  lienzo.className = 'visor-lienzo';
  hoja.replaceChildren(lienzo);
  const campo = $('input', controles);

  async function dibujar() {
    const mio = ++turno;
    dibujo?.cancel();
    const p = await pdf.getPage(pagina);
    if (mio !== turno || signal.aborted) return;
    const base = p.getViewport({ scale: 1 }), an = hoja.clientWidth - 48, al = hoja.clientHeight - 48;
    if (modo === 'ancho') escala = Math.min(an / base.width, 2.5);
    if (modo === 'pagina') escala = Math.min(an / base.width, al / base.height);
    escala = Math.max(0.2, Math.min(5, escala));
    const vp = p.getViewport({ scale: escala });
    // Los navegadores fallan con lienzos muy grandes: se limita la densidad, no el tamaño visible.
    const dens = Math.min(devicePixelRatio || 1, Math.sqrt(16e6 / (vp.width * vp.height)));
    lienzo.width = Math.floor(vp.width * dens);
    lienzo.height = Math.floor(vp.height * dens);
    lienzo.style.width = Math.floor(vp.width) + 'px';
    lienzo.style.height = Math.floor(vp.height) + 'px';
    campo.value = pagina;
    $('[data-zoom]', controles).textContent = Math.round(escala * 100) + ' %';
    $('[data-p=ant]', controles).disabled = pagina === 1;
    $('[data-p=sig]', controles).disabled = pagina === pdf.numPages;
    dibujo = p.render({ canvas: lienzo, viewport: vp, transform: [dens, 0, 0, dens, 0, 0] });
    try { await dibujo.promise; } catch (e) { if (e.name !== 'RenderingCancelledException') throw e; }
  }
  const ir = (n) => { const x = Math.max(1, Math.min(pdf.numPages, n || pagina)); campo.value = x; if (x !== pagina) { pagina = x; hoja.scrollTop = 0; dibujar(); } };
  const zoom = (f) => { modo = ''; escala *= f; dibujar(); };
  controles.onclick = (e) => {
    const a = e.target.closest('[data-p]')?.dataset.p;
    if (!a) return;
    if (a === 'ant') ir(pagina - 1); else if (a === 'sig') ir(pagina + 1);
    else if (a === 'menos') zoom(1 / 1.2); else if (a === 'mas') zoom(1.2);
    else { modo = a; dibujar(); }
  };
  campo.onchange = () => ir(Math.trunc(Number(campo.value)));
  hoja.onkeydown = (e) => {
    if (e.key === 'PageDown' || e.key === 'ArrowRight') { ir(pagina + 1); e.preventDefault(); }
    if (e.key === 'PageUp' || e.key === 'ArrowLeft') { ir(pagina - 1); e.preventDefault(); }
  };
  let ancho = hoja.clientWidth, espera;
  const obs = new ResizeObserver(() => {
    if (Math.abs(hoja.clientWidth - ancho) < 20 && modo !== 'pagina') return;
    ancho = hoja.clientWidth;
    clearTimeout(espera);
    espera = setTimeout(() => modo && !signal.aborted && dibujar(), 150);
  });
  await dibujar();
  obs.observe(hoja);
  limpiezas.push(() => obs.disconnect());
}

/* ---------- DOCX ---------- */
async function verDocx(bytes, hoja, controles, limpiezas, signal) {
  await Promise.all([script('mammoth.browser.min.js'), script('purify.min.js')]);
  const { value } = await window.mammoth.convertToHtml({ arrayBuffer: bytes.buffer });
  if (signal.aborted) return;
  const limpio = window.DOMPurify.sanitize(value, {
    ALLOWED_TAGS: ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'br', 'strong', 'em', 'b', 'i', 'u', 's', 'sup', 'sub', 'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tr', 'td', 'th', 'a', 'img'],
    ALLOWED_ATTR: ['href', 'src', 'alt', 'colspan', 'rowspan'], RETURN_DOM_FRAGMENT: true
  });
  $$('img', limpio).forEach((i) => { if (!/^data:image\//.test(i.getAttribute('src') || '')) i.remove(); });
  $$('a', limpio).forEach((a) => {
    if (/^(https?:|mailto:)/i.test(a.getAttribute('href') || '')) Object.assign(a, { target: '_blank', rel: 'noopener noreferrer' });
    else a.removeAttribute('href');
  });
  if (!limpio.textContent.trim() && !$('img', limpio)) throw new Error('El documento no tiene contenido legible');
  const art = document.createElement('article');
  art.className = 'docx';
  art.append(limpio);
  hoja.replaceChildren(art);
  pintar(controles, html`<small class="nota">Vista del contenido: el formato puede diferir del original</small>`);
}

/* ---------- XLS / XLSX ---------- */
async function verLibro(bytes, hoja, controles, limpiezas, signal) {
  const FILAS = 200;
  const w = new Worker(new URL('./xlsx.worker.js', import.meta.url));
  limpiezas.push(() => w.terminate());
  const pedir = (m, transferir) => new Promise((ok, mal) => {
    const limite = setTimeout(() => { w.terminate(); mal(new Error('El libro tardó demasiado en procesarse')); }, 60000);
    w.onmessage = ({ data }) => { clearTimeout(limite); data.error ? mal(new Error(data.error)) : ok(data); };
    w.onerror = () => { clearTimeout(limite); mal(new Error('No se pudo leer el libro')); };
    w.postMessage(m, transferir);
  });
  const { hojas } = await pedir({ bytes }, [bytes.buffer]);
  if (signal.aborted) return;
  if (!hojas.length) throw new Error('El libro no tiene hojas visibles');
  pintar(controles, html`<label class="visor-pagina">Hoja <select aria-label="Hoja del libro">${hojas.map((h) => html`<option>${h}</option>`)}</select></label><small class="nota" data-info></small>`);
  const sel = $('select', controles);

  const filas = (r, desde) => html`${r.filas.map((f, i) => html`<tr><th scope="row">${desde + i + 1}</th>${f.map((c) => c ? html`<td class="${c.n ? 'num' : ''}">${c.t}</td>` : html`<td></td>`)}</tr>`)}`;
  async function abrir() {
    sel.disabled = true;
    pintar(hoja, cargando('Leyendo hoja…'));
    try {
      const nombre = sel.value;
      let r = await pedir({ hoja: nombre, desde: 0, cantidad: FILAS });
      if (signal.aborted) return;
      $('[data-info]', controles).textContent = r.totalFilas ? `${r.totalFilas} filas × ${r.totalColumnas} columnas` + (r.columnas < r.totalColumnas ? ` (se muestran ${r.columnas} columnas)` : '') : '';
      if (!r.totalFilas) { pintar(hoja, html`<div class="vacio"><p>Esta hoja está vacía.</p></div>`); return; }
      pintar(hoja, html`<div class="libro"><table><thead><tr><th></th>${r.letras.map((l) => html`<th scope="col">${l}</th>`)}</tr></thead><tbody>${filas(r, 0)}</tbody></table>
        <button type="button" class="btn" data-mas>Mostrar más filas</button></div>`);
      const mas = $('[data-mas]', hoja);
      let n = r.filas.length;
      mas.hidden = n >= r.totalFilas;
      mas.onclick = async () => {
        mas.disabled = true;
        r = await pedir({ hoja: nombre, desde: n, cantidad: FILAS });
        $('tbody', hoja).insertAdjacentHTML('beforeend', filas(r, n).toString());
        n += r.filas.length;
        mas.disabled = false;
        mas.hidden = n >= r.totalFilas;
      };
    } finally { sel.disabled = false; }
  }
  sel.onchange = () => abrir().catch(() => pintar(hoja, html`<div class="vacio" role="alert"><p>No fue posible mostrar esta hoja.</p></div>`));
  await abrir();
}
