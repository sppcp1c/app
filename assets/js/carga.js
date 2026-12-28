/** Carga de documentos por fragmentos, con progreso y cancelación. */
import { aBase64, api, apiConReintentos, sha256 } from './api.js';
import { actual } from './auth.js';
import { opcionesAnio } from './documentos.js';
import { $, avisar, confirmar, html, icono, insigniaFormato, leerForm, pintar, tamanio } from './utils.js';

const FORMATOS = ['pdf', 'doc', 'docx', 'xls', 'xlsx'];

export async function iniciar(raiz) {
  const f = $('#c-form', raiz), zona = $('#c-zona', raiz), entrada = $('#c-archivo', raiz), ficha = $('#c-ficha', raiz);
  const error = $('#c-error', raiz), avance = $('#c-avance', raiz), exito = $('#c-exito', raiz);
  const limite = actual.configuracion.LimiteArchivoMB;
  let archivo = null, control = null;

  const { items } = await api('listarAreas');
  const areas = items.filter((a) => a.Activo && a.PuedeCargar);
  pintar(f.AreaID, html`${areas.length !== 1 && html`<option value="">Seleccione…</option>`}${areas.map((a) => html`<option value="${a.ID}">${a.Nombre}</option>`)}`);
  pintar(f.Anio, opcionesAnio());
  $('#c-limite', raiz).textContent = `PDF, DOC, DOCX, XLS o XLSX · hasta ${limite} MB`;

  const mostrarError = (t) => { error.textContent = t || ''; error.hidden = !t; };

  function elegir(a) {
    mostrarError();
    if (!a) return;
    const ext = a.name.split('.').pop().toLowerCase();
    const motivo = !FORMATOS.includes(ext) || !a.name.includes('.') ? 'Formato no admitido. Use PDF, DOC, DOCX, XLS o XLSX.'
      : a.size > limite * 1048576 ? `El archivo pesa ${tamanio(a.size)} y supera el máximo de ${limite} MB.`
        : !a.size ? 'El archivo está vacío.' : '';
    if (motivo) { quitar(); mostrarError(motivo); return; }
    archivo = a;
    exito.hidden = true;
    zona.hidden = true;
    ficha.hidden = false;
    pintar(ficha, html`${insigniaFormato(ext)}<span class="min-w-0 flex-1"><b class="block truncate font-medium">${a.name}</b><small class="text-slate-500">${tamanio(a.size)}</small></span>
      <button type="button" class="btn-icono" aria-label="Quitar archivo">${icono('x', 'h-5 w-5')}</button>`);
    $('button', ficha).onclick = quitar;
    if (!f.Titulo.value) f.Titulo.value = a.name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').slice(0, 200);
  }
  function quitar() { archivo = null; entrada.value = ''; ficha.hidden = true; zona.hidden = false; }

  entrada.onchange = () => elegir(entrada.files[0]);
  ['dragenter', 'dragover'].forEach((t) => zona.addEventListener(t, (e) => { e.preventDefault(); zona.classList.add('encima'); }));
  ['dragleave', 'drop'].forEach((t) => zona.addEventListener(t, (e) => { e.preventDefault(); zona.classList.remove('encima'); }));
  zona.addEventListener('drop', (e) => {
    if (e.dataTransfer.files.length > 1) mostrarError('Cargue un archivo por vez.');
    else elegir(e.dataTransfer.files[0]);
  });

  if (!areas.length) { mostrarError('No tiene un área activa en la que pueda cargar documentos. Consulte a un administrador.'); $('fieldset', f).disabled = true; }

  const progreso = (p, texto, cancelable = true) => {
    avance.hidden = false;
    $('progress', avance).value = p;
    $('[data-texto]', avance).textContent = texto;
    $('[data-cancelar]', avance).hidden = !cancelable;
  };
  $('[data-cancelar]', avance).onclick = () => control?.abort();
  const antesDeSalir = (e) => e.preventDefault();

  f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (control) return;
    mostrarError();
    if (!archivo) { mostrarError('Seleccione el archivo que desea cargar.'); return; }
    const datos = leerForm(f), campos = $('fieldset', f);
    control = new AbortController();
    campos.disabled = true;
    window.addEventListener('beforeunload', antesDeSalir);
    try {
      const doc = await subir(archivo, datos, control.signal, progreso);
      f.reset();
      quitar();
      pintar(exito, html`${icono('circle-check', 'h-6 w-6 shrink-0')}<span class="flex-1"><b>«${doc.Titulo}»</b> quedó registrado en ${doc.AreaNombre}, ${doc.Anio}.</span>
        <a class="btn" href="#repositorio">Ver repositorio</a>`);
      exito.hidden = false;
      avisar('Documento cargado correctamente.');
    } catch (e) {
      if (e.name === 'AbortError') avisar('Carga cancelada.', 'info');
      else mostrarError(e.message);
    } finally {
      control = null;
      campos.disabled = false;
      avance.hidden = true;
      window.removeEventListener('beforeunload', antesDeSalir);
    }
  });
}

async function subir(archivo, datos, signal, progreso) {
  progreso(0, 'Verificando el archivo…');
  let bytes;
  try { bytes = new Uint8Array(await archivo.arrayBuffer()); } catch { throw new Error('No se pudo leer el archivo. Si está abierto en otro programa, ciérrelo.'); }
  const pedido = { ...datos, nombre: archivo.name, mime: archivo.type, tamanio: bytes.length, hash: await sha256(bytes) };
  let c;
  try {
    c = await api('iniciarCarga', pedido, { signal });
  } catch (e) {
    if (e.codigo !== 'SIMILAR') throw e;
    if (!await confirmar('Posible duplicado', e.message + ' ¿Desea cargarlo de todos modos?', 'Cargar igual')) throw new DOMException('', 'AbortError');
    c = await api('iniciarCarga', { ...pedido, confirmarSimilar: true }, { signal });
  }
  try {
    let n = 0;
    while (n < bytes.length) {
      progreso(n / bytes.length, `Subiendo ${tamanio(n)} de ${tamanio(bytes.length)}`);
      // El servidor informa cuánto recibió: así una falla de red no duplica ni saltea bytes.
      n = (await apiConReintentos('subirFragmento', { cargaId: c.cargaId, desde: n, base64: aBase64(bytes.subarray(n, n + c.fragmento)) }, { signal })).recibido;
    }
    signal.throwIfAborted();
  } catch (e) {
    if (e.name === 'AbortError') await api('cancelarCarga', { cargaId: c.cargaId }).catch(() => { /* la limpieza diaria lo retira */ });
    throw e;
  }
  progreso(1, 'Registrando el documento…', false);
  return apiConReintentos('subirDocumento', { cargaId: c.cargaId });
}
