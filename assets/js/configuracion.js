/** Configuración general. */
import { api } from './api.js';
import { actual } from './auth.js';
import { $, aplicarMarca, avisar, leerForm, ocupado } from './utils.js';

export async function iniciar(raiz) {
  const f = $('#co-form', raiz), error = $('.error-form', f);
  const c = await api('obtenerConfiguracion');
  ['NombreSistema', 'LogoURL', 'ColorPrincipal', 'ColorSecundario', 'LimiteArchivoMB'].forEach((k) => { f[k].value = c[k]; });
  f.LimiteArchivoMB.max = c.LimiteMaximoMB;
  $('[data-maximo]', f).textContent = `Entre 1 y ${c.LimiteMaximoMB} MB.`;
  f.addEventListener('submit', (e) => {
    e.preventDefault();
    error.hidden = true;
    ocupado($('button', f), async () => {
      try {
        const n = await api('actualizarConfiguracion', leerForm(f));
        actual.configuracion = n;
        aplicarMarca(n);
        avisar('Configuración guardada.');
      } catch (x) { error.textContent = x.message; error.hidden = false; }
    });
  });
}
