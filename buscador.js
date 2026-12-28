/** Buscador y filtros combinables del repositorio. */
import { $, $$, html, pintar } from './utils.js';

const FORMATOS = ['pdf', 'doc', 'docx', 'xls', 'xlsx'];

/**
 * Conecta el formulario de filtros. `alCambiar(filtros)` se llama con todos los criterios juntos.
 * Devuelve { valores, cargarOpciones }.
 */
export function crearBuscador(form, { areas, admin, inicial, alCambiar }) {
  const opciones = (sel, todas, lista) => {
    const previo = sel.value;
    pintar(sel, html`<option value="">${todas}</option>${lista.map(([v, t]) => html`<option value="${v}">${t}</option>`)}`);
    sel.value = previo;
    if (sel.selectedIndex < 0) sel.value = '';
  };
  opciones(form.areaId, 'Todas', areas.map((a) => [a.ID, a.Nombre + (a.Activo ? '' : ' (inactiva)')]));
  opciones(form.extension, 'Todos', FORMATOS.map((f) => [f, f.toUpperCase()]));
  if (admin) form.estado.append(new Option('En papelera', 'Eliminado'));
  form.texto.value = inicial.texto || '';

  const valores = () => Object.fromEntries([...new FormData(form)].map(([k, v]) => [k, v.trim()]).filter(([, v]) => v));
  const activos = () => {
    const n = Object.entries(valores()).filter(([k, v]) => k !== 'texto' && !(k === 'estado' && v === 'Activo')).length;
    const m = $('[data-activos]', form);
    m.textContent = n;
    m.hidden = !n;
  };
  let espera;
  const lanzar = () => { clearTimeout(espera); activos(); alCambiar(valores()); };

  form.addEventListener('submit', (e) => { e.preventDefault(); lanzar(); });
  form.texto.addEventListener('input', () => { clearTimeout(espera); espera = setTimeout(lanzar, 600); });
  $$('select, input[type=date]', form).forEach((c) => c.addEventListener('change', lanzar));
  $('[data-limpiar]', form).onclick = () => { form.reset(); form.texto.value = ''; lanzar(); };
  const panel = $('[data-panel]', form), alternar = $('[data-alternar]', form);
  alternar.onclick = () => alternar.setAttribute('aria-expanded', panel.classList.toggle('abierto'));

  return {
    valores,
    /** Años y usuarios existentes, informados por el servidor en cada consulta. */
    cargarOpciones(f) {
      opciones(form.anio, 'Todos', f.anios.map((a) => [a, a]));
      opciones(form.usuario, 'Todos', f.usuarios.map((u) => [u.Usuario, u.Nombre]));
    }
  };
}
