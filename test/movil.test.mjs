// La app de Android (movil/): las copias que abren al instante (public/v2/js/nativa.js) y que lo nativo, el servidor y la web
// digan lo mismo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const lee = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const sinApp = !existsSync(new URL('../movil/android/app/src/main/AndroidManifest.xml', import.meta.url)) && 'la app no se sube a Vercel (.vercelignore borra los archivos y deja las carpetas)';
const guardado = new Map(), avisos = [];
globalThis.self = globalThis;
globalThis.caches = { open: async () => ({ match: async (u) => guardado.get(u)?.clone(), put: async (u, r) => { guardado.set(u, r); }, delete: async (u) => guardado.delete(u), keys: async () => [...guardado.keys()] }) };
globalThis.dispatchEvent = (e) => { avisos.push([e.type, e.detail]); return true; };
const { copias, deHoy, inicia, paginaWeb } = await import('../public/v2/js/nativa.js');
const { datos } = await import('../public/v2/js/base.js');
const espera = () => new Promise((r) => { setTimeout(r, 20); });
const pon = (u, d, at = Date.now()) => guardado.set(u, new Response(JSON.stringify(d), { headers: { 'x-at': String(at) } }));

test('app: con copia de hoy se ve al instante y lo nuevo entra solo; sin ella se espera la red', async () => {
  const U = '/api/app/jugadas'; let suelta; const red = new Promise((r) => { suelta = r; });
  assert.deepEqual(await copias(U, async () => ({ v: 1 })), { v: 1 }, 'la primera vez viene de la red'); await espera();
  assert.deepEqual(await copias(U, () => red), { v: 1 }, 'no espera la red');
  suelta({ v: 2 }); await espera();
  assert.deepEqual(await guardado.get(U).clone().json(), { v: 2 }); assert.deepEqual(await datos('jugadas'), { v: 2 }, 'la pantalla que repinta ya recibe lo nuevo');
  assert.equal(avisos.length, 0);
});

test('app: sin red se ve lo guardado y se dice de cuándo es; un «no existe» del servidor se respeta', async () => {
  const U = '/api/app/partido?id=1', ayer = Date.now() - 30 * 36e5, caida = async () => { throw Object.assign(new Error('x'), { red: true }); }; avisos.length = 0;
  pon(U, { v: 'ayer' }, ayer);
  assert.deepEqual(await copias(U, async () => ({ v: 'hoy' })), { v: 'hoy' }, 'una copia de ayer no se muestra como si fuera de hoy'); await espera();
  pon(U, { v: 'ayer' }, ayer); assert.deepEqual(await copias(U, caida), { v: 'ayer' }); assert.deepEqual(avisos, [['oddsy:copia', new Date(ayer).toISOString()]]);
  pon(U, { v: 'hoy' }); assert.deepEqual(await copias(U, caida, true), { v: 'hoy' }, 'al refrescar sin red queda lo último');
  await assert.rejects(copias(U, async () => { throw Object.assign(new Error('no'), { status: 404 }); }, true), { status: 404 });
  await assert.rejects(copias('/api/app/nada', caida), { red: true });
  const m = '/api/app/marcadores'; await copias(m, async () => ({ vivos: 1 })); await espera(); assert.equal(guardado.has(m), false, 'los marcadores en vivo no se guardan');
});

test('app: una copia es de hoy por el día de Colombia y dura 12 horas', () => {
  const t = Date.parse('2026-12-27T15:00:00-05:00');
  assert.equal(deHoy(t - 36e5, t), true); assert.equal(deHoy(t - 13 * 36e5, t), false); assert.equal(deHoy(t + 6e4, t), false);
  assert.equal(deHoy(Date.parse('2026-12-26T23:50:00-05:00'), Date.parse('2026-12-27T00:10:00-05:00')), false);
  assert.equal(typeof inicia, 'function');
});

test('app: la dirección de vuelta, el paquete y la firma coinciden en Android, el servidor y la web', { skip: sinApp }, () => {
  const manifiesto = lee('movil/android/app/src/main/AndroidManifest.xml'), config = JSON.parse(lee('movil/capacitor.config.json')), rutas = lee('movil/android/app/src/main/java/bet/oddsy/app/Rutas.java');
  assert.match(manifiesto, /android:host="oddsybet\.vercel\.app" android:path="\/api\/auth\/callback\/app"/); assert.match(rutas, /VUELTA = "\/api\/auth\/callback\/app"/);
  assert.equal(manifiesto.match(/android:scheme="https"/g).length, 1, 'la app solo captura esa dirección: lo demás de la web sigue en el navegador');
  assert.ok(JSON.parse(lee('vercel.json')).rewrites.some((r) => r.source === '/api/auth/callback/app' && r.destination === '/api/auth/callback-app'), 'Vercel no reparte rutas de dos tramos a api/auth/[...path]');
  assert.deepEqual([config.appId, config.server.hostname, config.appendUserAgent], ['bet.oddsy.app', 'oddsybet.vercel.app', 'OddsyApp/1']);
  assert.match(lee('public/abrir-app.js'), /scheme=oddsybet;package=bet\.oddsy\.app/);
  const [enlace] = JSON.parse(lee('public/.well-known/assetlinks.json')); assert.equal(enlace.target.package_name, config.appId);
  for (const f of enlace.target.sha256_cert_fingerprints) assert.match(f, /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
  // Lo que pide la web no puede pasar de lo que sabe hacer el APK que se compila de este mismo repositorio.
  assert.ok(Number(lee('movil/android/app/src/main/java/bet/oddsy/app/Paquete.java').match(/NATIVA = (\d+)/)[1]) >= Number(lee('scripts/build.mjs').match(/^const NATIVA = (\d+)/m)[1]));
  for (const p of ['lista', 'abre', 'guarda']) assert.match(lee('movil/android/app/src/main/java/bet/oddsy/app/OddsyPlugin.java'), new RegExp(`public void ${p}\\(PluginCall`));
});

test('app: las páginas para buscadores se abren encima de la app, no en su lugar', async () => {
  const { ES_WEB } = await import('../lib/web/index.mjs');
  const suyas = [...lee('public/index.html').matchAll(/href="(\/[^"#]*)"/g)].map(([, u]) => u);
  assert.ok(suyas.some((u) => ES_WEB.test(u)));
  for (const u of suyas) assert.equal(paginaWeb(u), ES_WEB.test(u), u);
  for (const u of ['/', '/clasica.html', '/legal/terminos.html', '/api/auth/google']) assert.equal(paginaWeb(u), false, u);
});
