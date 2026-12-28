/**
 * SÓLO PARA PRUEBAS. Sirve el frontend real y ejecuta el backend real sobre servicios de Google
 * emulados en memoria (los datos se pierden al cerrar). Uso: node tests/servidor.js [puerto]
 */
const http = require('http'), fs = require('fs'), path = require('path');
const { crearEntorno } = require('./entorno-gas.js');
const RAIZ = path.join(__dirname, '..', 'coordinacion');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.wasm': 'application/wasm' };

function iniciar(puerto = 8080) {
  const e = crearEntorno();
  e.ctx._setup();
  const clave = /contraseña: (\S+)/.exec(e.logs.join('\n'))[1];
  const srv = http.createServer((q, r) => {
    const ruta = decodeURIComponent(new URL(q.url, 'http://x').pathname);
    if (ruta === '/api') {
      const p = [];
      q.on('data', (d) => p.push(d)).on('end', () => { r.setHeader('Content-Type', 'application/json'); r.end(e.post(Buffer.concat(p).toString())); });
      return;
    }
    if (ruta === '/assets/js/config.js') { r.setHeader('Content-Type', 'text/javascript'); r.end("export const CONFIG = { API_URL: '/api' };"); return; }
    const f = path.join(RAIZ, ruta === '/' ? 'index.html' : ruta);
    if (!f.startsWith(RAIZ + path.sep) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.statusCode = 404; r.end(); return; }
    r.setHeader('Content-Type', MIME[path.extname(f)] || 'application/octet-stream');
    fs.createReadStream(f).pipe(r);
  });
  return new Promise((ok) => srv.listen(puerto, '127.0.0.1', () => ok({ srv, e, clave, url: 'http://localhost:' + srv.address().port })));
}
module.exports = { iniciar };
if (require.main === module) iniciar(Number(process.argv[2]) || 8080).then((s) => console.log(`${s.url} — usuario: admin — contraseña: ${s.clave}`));
