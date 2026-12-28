/** Sesión del usuario y cambio de contraseña. */
import { api, sesion } from './api.js';
import { avisar, formulario, html } from './utils.js';

/** Datos de la sesión actual: { usuario, permisos, configuracion }. */
export let actual = null;

export async function ingresar(usuario, password) {
  const r = await api('loginAdmin', { usuario, password });
  sesion.token = r.token;
}

export async function cargarSesion() {
  if (!sesion.token) { location.replace('login.html'); return new Promise(() => {}); }
  actual = await api('verificarSesion');
  return actual;
}

export async function salir() {
  try { await api('logout'); } catch { /* la sesión local se cierra igual */ }
  sesion.token = null;
  location.replace('login.html');
}

export function cambiarPassword() {
  formulario('Cambiar contraseña', html`
    <label class="campo">Contraseña actual<input type="password" name="actual" required autocomplete="current-password"></label>
    <label class="campo">Contraseña nueva<input type="password" name="nueva" required minlength="10" maxlength="128" autocomplete="new-password">
      <small>Mínimo 10 caracteres, con letras y números.</small></label>
    <label class="campo">Repetir contraseña nueva<input type="password" name="repetida" required autocomplete="new-password"></label>`,
  async (d) => {
    if (d.nueva !== d.repetida) throw new Error('Las contraseñas nuevas no coinciden.');
    sesion.token = (await api('cambiarPassword', { actual: d.actual, nueva: d.nueva })).token;
    avisar('Contraseña actualizada. Se cerraron las demás sesiones.');
  });
}
