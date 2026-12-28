/** Comunicación con el backend de Apps Script. */
import { CONFIG } from './config.js';

const CLAVE = 'coordinacion.token';
export const sesion = {
  // sessionStorage: la sesión no sobrevive al cierre de la pestaña.
  get token() { return sessionStorage.getItem(CLAVE); },
  set token(v) { v ? sessionStorage.setItem(CLAVE, v) : sessionStorage.removeItem(CLAVE); }
};

export class ErrorApi extends Error {
  constructor(mensaje, codigo) { super(mensaje); this.codigo = codigo; }
}

/** Ejecuta una acción y devuelve `data`. Lanza ErrorApi con un mensaje apto para mostrar. */
export async function api(accion, datos = {}, { signal } = {}) {
  if (!CONFIG.API_URL) throw new ErrorApi('Falta configurar API_URL en assets/js/config.js (ver README).', 'CONFIG');
  let r;
  try {
    // text/plain evita la consulta previa CORS (OPTIONS), que Apps Script no atiende.
    const resp = await fetch(CONFIG.API_URL, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, signal,
      credentials: 'omit', body: JSON.stringify({ accion, token: sesion.token, datos })
    });
    r = await resp.json();
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new ErrorApi('No se pudo conectar con el servidor. Compruebe su conexión e intente nuevamente.', 'RED');
  }
  if (r.ok) return r.data;
  if (r.codigo === 'SESION') {
    sesion.token = null;
    location.replace('login.html?vencida=1');
  }
  throw new ErrorApi(r.error || 'Error desconocido.', r.codigo);
}

/** Repite ante fallas de red. Usar sólo con operaciones que se pueden repetir sin efectos. */
export async function apiConReintentos(accion, datos, opciones) {
  for (let i = 0; ; i++) {
    try {
      return await api(accion, datos, opciones);
    } catch (e) {
      if (!['RED', 'OCUPADO'].includes(e.codigo) || i === 3) throw e;
      await new Promise((ok) => setTimeout(ok, 1000 * 2 ** i));
    }
  }
}

/* ---------- Archivos ---------- */

export function aBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 32768));
  return btoa(s);
}
function deBase64(b64) {
  const s = atob(b64), b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  return b;
}
export async function sha256(bytes) {
  if (!window.crypto?.subtle) throw new ErrorApi('Este sitio debe abrirse por HTTPS.', 'CONFIG');
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((x) => x.toString(16).padStart(2, '0')).join('');
}

/**
 * Trae un archivo completo por fragmentos, con `visualizarDocumento` o `descargarDocumento`.
 * Devuelve { vistaPrevia, formato, bytes, … }; comprueba tamaño y hash.
 */
export async function traerArchivo(accion, id, { signal, progreso } = {}) {
  let r = await api(accion, { ID: id }, { signal });
  if (!r.vistaPrevia) return r;
  const info = r, bytes = new Uint8Array(r.total);
  let n = 0;
  for (;;) {
    const parte = deBase64(r.base64);
    bytes.set(parte, r.desde);
    n += parte.length;
    progreso?.(n / info.total);
    if (r.siguiente === null) break;
    r = await apiConReintentos(accion, { ID: id, desde: r.siguiente }, { signal });
  }
  if (n !== info.total || (info.hash && await sha256(bytes) !== info.hash)) {
    throw new ErrorApi('El archivo llegó incompleto o dañado. Intente nuevamente.', 'INTEGRIDAD');
  }
  delete info.base64;
  return { ...info, bytes };
}
