/** Arranque, navegación y carga de vistas. */
import { actual, cambiarPassword, cargarSesion, salir } from './auth.js';
import { $, $$, aplicarMarca, cargando, fallo, html, icono, iconos, nombreRol, pintar } from './utils.js';

/** Cada vista tiene su HTML en views/ y un módulo que exporta iniciar(contenedor, parametros). */
const VISTAS = {
  dashboard: { titulo: 'Panel principal', icono: 'layout-dashboard', modulo: './dashboard.js' },
  repositorio: { titulo: 'Repositorio documental', icono: 'library', modulo: './documentos.js' },
  carga: { titulo: 'Cargar documento', icono: 'upload', modulo: './carga.js', permiso: 'cargar' },
  areas: { titulo: 'Áreas', icono: 'folder-tree', modulo: './areas.js', permiso: 'administrar' },
  accesos: { titulo: 'Acceso por área', icono: 'shield-check', modulo: './accesos.js', permiso: 'restringir' },
  usuarios: { titulo: 'Usuarios', icono: 'users', modulo: './usuarios.js', permiso: 'administrar' },
  auditoria: { titulo: 'Auditoría', icono: 'scroll-text', modulo: './auditoria.js', permiso: 'administrar' },
  configuracion: { titulo: 'Configuración', icono: 'settings', modulo: './configuracion.js', permiso: 'administrar' }
};
const permitida = (v) => VISTAS[v] && (!VISTAS[v].permiso || actual.permisos[VISTAS[v].permiso]);
const plantillas = {};
let turno = 0;

async function navegar() {
  const [ruta, consulta] = location.hash.slice(1).split('?');
  const nombre = permitida(ruta) ? ruta : 'dashboard';
  const vista = VISTAS[nombre], mio = ++turno, zona = $('#vista');
  $$('#menu a').forEach((a) => (a.dataset.vista === nombre ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  $('#titulo').textContent = vista.titulo;
  document.title = vista.titulo + ' — ' + actual.configuracion.NombreSistema;
  menu(false);
  pintar(zona, cargando());
  try {
    plantillas[nombre] ??= await fetch(`views/${nombre}.html`).then((r) => {
      if (!r.ok) throw new Error('No se pudo cargar la pantalla.');
      return r.text();
    });
    const modulo = await import(vista.modulo);
    if (mio !== turno) return; // el usuario ya pasó a otra pantalla
    const cont = document.createElement('div');
    cont.innerHTML = plantillas[nombre];
    zona.replaceChildren(cont);
    iconos(cont);
    zona.scrollTop = 0;
    await modulo.iniciar(cont, new URLSearchParams(consulta));
  } catch (e) {
    if (mio === turno) fallo(zona, e, navegar);
  }
}

function menu(abrir) {
  $('#lateral').classList.toggle('abierto', abrir);
  $('#velo').hidden = !abrir;
  $('#abrir-menu').setAttribute('aria-expanded', abrir);
}

async function arrancar() {
  try { await cargarSesion(); } catch (e) { fallo($('#vista'), e, arrancar); return; }
  aplicarMarca(actual.configuracion);
  pintar($('#menu'), html`${Object.keys(VISTAS).filter(permitida).map((v) =>
    html`<a href="#${v}" data-vista="${v}">${icono(VISTAS[v].icono, 'h-5 w-5')}<span>${VISTAS[v].titulo}</span></a>`)}`);
  $('#version').textContent = 'Versión ' + actual.configuracion.Version;
  const u = actual.usuario;
  $('#u-nombre').textContent = u.Nombre;
  $('#u-rol').textContent = nombreRol(u.Rol) + (u.AreaNombre ? ' · ' + u.AreaNombre : '');
  $('#u-inicial').textContent = u.Nombre.charAt(0).toUpperCase();
  $('#abrir-menu').onclick = () => menu(true);
  $('#velo').onclick = () => menu(false);
  $('#salir').onclick = salir;
  $('#clave').onclick = cambiarPassword;
  $('#busqueda-rapida').addEventListener('submit', (e) => {
    e.preventDefault();
    const t = $('input', e.target).value.trim();
    location.hash = 'repositorio?texto=' + encodeURIComponent(t) + '&n=' + Date.now();
    e.target.reset();
  });
  window.addEventListener('hashchange', navegar);
  navegar();
}
iconos();
arrancar();
