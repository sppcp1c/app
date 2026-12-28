import { api, sesion } from './api.js';
import { ingresar } from './auth.js';
import { $, aplicarMarca, iconos, ocupado } from './utils.js';

iconos();
const error = $('#error');
const mostrar = (t) => { error.textContent = t; error.hidden = false; };

if (sesion.token) location.replace('index.html');
else {
  if (new URLSearchParams(location.search).has('vencida')) mostrar('Su sesión venció. Ingrese nuevamente.');
  api('configuracionPublica').then(aplicarMarca).catch((e) => mostrar(e.message));
}

$('#ver').onclick = () => {
  const c = $('#password'), visible = c.type === 'password';
  c.type = visible ? 'text' : 'password';
  $('#ver').setAttribute('aria-pressed', visible);
};
$('#form-login').addEventListener('submit', (e) => {
  e.preventDefault();
  error.hidden = true;
  ocupado($('#entrar'), async () => {
    try {
      await ingresar($('#usuario').value, $('#password').value);
      location.replace('index.html');
    } catch (x) { mostrar(x.message); $('#password').select(); }
  });
});
