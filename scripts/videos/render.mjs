// Rehace los videos cortos de Oddsy (public/v2/video/<id>.mp4 y .jpg) sin dependencias: Edge o Chrome sin ventana + ffmpeg.
//   node scripts/videos/render.mjs                      todos (hasta 3 navegadores a la vez)
//   node scripts/videos/render.mjs futbol-90 tenis-cuota  solo esos
//   node scripts/videos/render.mjs --hoja futbol-90 1,3,5 salida.jpg   cuadros sueltos en una hoja, sin codificar
//   node scripts/videos/render.mjs --portadas [ids]      solo las portadas
//   node scripts/videos/render.mjs --ver                 deja el servidor abierto: http://127.0.0.1:5199/?id=futbol-90
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import http from 'node:http'; import { fileURLToPath } from 'node:url';
const AQUI = path.dirname(fileURLToPath(import.meta.url)), RAIZ = path.resolve(AQUI, '../..'), DESTINO = path.join(RAIZ, 'public/v2/video'), W = 720, H = 1280, FPS = 30, A_LA_VEZ = 3, TOPE = 900 * 1024;
const TODOS = ['futbol-90', 'futbol-empate', 'futbol-goles', 'basket-linea', 'basket-racha', 'basket-minutos', 'tenis-superficie', 'tenis-retiro', 'tenis-cuota'];
const NAVEGADOR = [process.env.NAVEGADOR, 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(x => x && fs.existsSync(x));
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.woff2': 'font/woff2' }, buzones = new Map(); // buzón: a dónde van los cuadros de cada trabajo

const servidor = http.createServer(async (q, r) => {
  const u = new URL(q.url, 'http://x');
  if (q.method === 'POST') { const [, , trabajo] = u.pathname.split('/'), partes = []; for await (const p of q) partes.push(p); try { await buzones.get(trabajo)(Buffer.concat(partes)); r.writeHead(204).end(); } catch (e) { r.writeHead(500).end(String(e)); } return; }
  const base = u.pathname.startsWith('/fuentes/') ? path.join(RAIZ, 'public/fonts') : AQUI, f = path.normalize(path.join(base, u.pathname.replace(/^\/fuentes/, '') === '/' ? 'index.html' : u.pathname.replace(/^\/fuentes/, '')));
  if (!f.startsWith(base) || !fs.existsSync(f)) return r.writeHead(404).end(); r.writeHead(200, { 'content-type': TIPOS[path.extname(f)] ?? 'application/octet-stream', 'cache-control': 'no-store' }); fs.createReadStream(f).pipe(r);
});
const abrir = puerto => new Promise(ok => servidor.listen(puerto, '127.0.0.1', () => ok(servidor.address().port)));

async function pagina(id, puerto, haz) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oddsy-video-')), p = spawn(NAVEGADOR, ['--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + dir, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-gpu', '--disable-background-networking', '--mute-audio', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  try {
    const url = await new Promise((ok, mal) => { let s = ''; p.stderr.on('data', d => { s += d; const m = s.match(/ws:\/\/\S+/); if (m) ok(m[0]); }); setTimeout(() => mal(Error('el navegador no abrió')), 20000).unref(); });
    const t = await (await fetch(`http://127.0.0.1:${new URL(url).port}/json/new?about:blank`, { method: 'PUT' })).json(), ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(ok => ws.onopen = ok);
    let n = 0; const espera = new Map(), errores = []; ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id) { espera.get(m.id)?.(m); espera.delete(m.id); } else if (m.method === 'Runtime.exceptionThrown') errores.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text); };
    const c = (method, params = {}) => new Promise(ok => { espera.set(++n, ok); ws.send(JSON.stringify({ id: n, method, params })); });
    const ev = async x => { const r = await c('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true }), mal = r.result?.exceptionDetails; if (mal) throw Error(id + ': ' + (mal.exception?.description ?? mal.text)); return r.result.result.value; };
    await c('Runtime.enable'); await c('Page.enable'); await c('Page.navigate', { url: `http://127.0.0.1:${puerto}/?id=${id}&sin=1` });
    for (let i = 0; ; i++) { if (await ev('window.listo===true')) break; if (errores.length || i > 100) throw Error(id + ' no cargó: ' + errores.join('\n')); await new Promise(ok => setTimeout(ok, 100)); }
    const tope = new Promise((_, mal) => setTimeout(() => mal(Error(id + ': pasó de 12 minutos')), 720000).unref()), r = await Promise.race([haz(ev), tope]); await c('Browser.close').catch(() => {}); return r;
  } finally { await new Promise(ok => setTimeout(ok, 300)); if (p.exitCode === null) p.kill(); for (let i = 0; i < 20; i++) try { fs.rmSync(dir, { recursive: true, force: true }); break; } catch { await new Promise(ok => setTimeout(ok, 400)); } }
}
const CRUDO = ['-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`], ff = args => { const p = spawn('ffmpeg', ['-y', '-loglevel', 'error', ...args], { stdio: ['pipe', 'inherit', 'inherit'] }); const fin = new Promise((ok, mal) => p.on('close', k => k ? mal(Error('ffmpeg ' + k)) : ok())); return { fin, cuadro: b => new Promise((ok, mal) => p.stdin.write(b, e => e ? mal(e) : ok())), cerrar: () => { p.stdin.end(); return fin; } }; };

// se arma en la carpeta temporal y se copia al final: OneDrive puede tener tomado el destino
const entregar = async (de, a) => { for (let i = 0; ; i++) try { fs.copyFileSync(de, a); fs.rmSync(de, { force: true }); return fs.statSync(a).size; } catch (e) { if (i > 20) throw e; await new Promise(ok => setTimeout(ok, 500)); } };
const jpg = async (ev, id, clave, avisos) => { // portada: baja la calidad hasta caber en 60 KB
  const f = path.join(os.tmpdir(), `oddsy-${id}-${process.pid}.jpg`); let crudo; buzones.set(clave, async b => { crudo = b; }); avisos.push(...await ev(`portada('/c/${clave}')`));
  for (const [q, croma] of [[3, 444], [4, 444], [5, 444], [6, 444], [8, 444], [6, 420], [8, 420], [10, 420], [13, 420]]) { const x = ff([...CRUDO, '-i', '-', '-frames:v', '1', '-vf', 'scale=out_range=pc,format=yuvj' + croma + 'p', '-huffman', 'optimal', '-q:v', String(q), f]); await x.cuadro(crudo); await x.cerrar(); if (fs.statSync(f).size <= 60000) break; } return entregar(f, path.join(DESTINO, id + '.jpg')); };
const video = (id, puerto, soloPortada) => pagina(id, puerto, async ev => { const t0 = Date.now(), avisos = [], f = path.join(os.tmpdir(), `oddsy-${id}-${process.pid}.mp4`), portada = await jpg(ev, id, id + '-p', avisos); if (soloPortada) return console.log(id, 'portada', portada, avisos.length ? '\n  ' + avisos.join('\n  ') : '');
  // primero un intermedio sin pérdida; después, el H.264 con la mejor calidad que quepa en el tope
  const medio = path.join(os.tmpdir(), `oddsy-${id}-${process.pid}.mkv`), x = ff([...CRUDO, '-r', String(FPS), '-i', '-', '-an', '-c:v', 'libx264rgb', '-qp', '0', '-preset', 'ultrafast', medio]); buzones.set(id, x.cuadro); avisos.push(...await ev(`rodar('/c/${id}')`)); await x.cerrar(); let crf;
  try { for (crf of process.env.CRF ? [process.env.CRF] : [22, 24, 26, 27, 28, 29, 30, 31]) { await ff(['-i', medio, '-an', '-vf', 'scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int,format=yuv420p', '-c:v', 'libx264', '-profile:v', 'high', '-level', '4.0', '-preset', 'slower', '-tune', 'animation', '-crf', String(crf), '-g', '300', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv', '-movflags', '+faststart', f]).cerrar(); if (fs.statSync(f).size <= TOPE) break; } } finally { fs.rmSync(medio, { force: true }); }
  const peso = await entregar(f, path.join(DESTINO, id + '.mp4'));
  console.log(`${id}: ${await ev('dur')} s, ${(peso / 1024).toFixed(0)} KB (crf ${crf}), portada ${(portada / 1024).toFixed(0)} KB, ${((Date.now() - t0) / 1000).toFixed(0)} s`, [...new Set(avisos)].map(a => '\n  aviso: ' + a).join('')); });

const args = process.argv.slice(2);
if (args[0] === '--ver') console.log(`http://127.0.0.1:${await abrir(5199)}/?id=${args[1] ?? TODOS[0]}  (espacio: pausa, flechas: cuadro a cuadro)`);
else { const puerto = await abrir(0); let mal = 0; try {
  if (args[0] === '--hoja') { const [, id, ts, salida] = args, l = ts.split(',').map(Number), col = Math.min(l.length, +(process.env.COL ?? 4)); await pagina(id, puerto, async ev => { const x = ff([...CRUDO, '-r', '1', '-i', '-', '-vf', `scale=${process.env.ANCHO ?? 360}:-2,tile=${col}x${Math.ceil(l.length / col)}:padding=8:color=0x666666`, '-frames:v', '1', '-q:v', '3', salida]); buzones.set('h', x.cuadro); const a = l.includes(-1) ? await ev(`portada('/c/h')`) : await ev(`sueltos('/c/h',${JSON.stringify(l)})`); await x.cerrar(); console.log(id, 'dura', await ev('dur'), a.map(k => '\n  aviso: ' + k).join('')); }); }
  else { const solo = args[0] === '--portadas', ids = (solo ? args.slice(1) : args).filter(x => TODOS.includes(x)), cola = ids.length ? [...ids] : [...TODOS]; fs.mkdirSync(DESTINO, { recursive: true }); await Promise.all(Array.from({ length: A_LA_VEZ }, async () => { while (cola.length) { const id = cola.shift(); try { await video(id, puerto, solo); } catch (e) { mal = 1; console.error(e); } } })); }
} catch (e) { mal = 1; console.error(e); } servidor.close(); process.exit(mal); }
