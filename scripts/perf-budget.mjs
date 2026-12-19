// Presupuesto de rendimiento de la portada de Oddsy. Arranca server.mjs en un puerto propio, carga la portada con
// Playwright en un perfil móvil (Pixel 7, red tipo «4G rápida» y CPU 4× más lenta) y mide:
//   · peso transferido de JS y CSS (los bytes que viajan; el servidor local no comprime, así que también se
//     reporta el estimado con gzip, que es lo que entrega Vercel),
//   · número de peticiones,
//   · tiempos: DOMContentLoaded, primer contenido pintado (FCP) y hasta ver partidos (la vista ya sin esqueleto).
// Dos escenarios: «primera visita» (sin service worker ni caché) y «segunda visita» (con el service worker ya instalado,
// que sirve el cascarón y los datos desde caché). Sale con código 1 si se supera algún presupuesto.
//
// Uso: node scripts/perf-budget.mjs            (PW=/ruta/a/playwright si no está en el path de módulos)
//      RUNS=5 node scripts/perf-budget.mjs     (más pasadas; se reporta la mediana)
//      BASE=https://oddsybet.vercel.app node scripts/perf-budget.mjs   (mide un despliegue en vez de arrancar el servidor)
//      JSON=1 … imprime además el resultado en JSON.
// Los tiempos dependen de la máquina y de ESPN: por eso el servidor se calienta antes (una carga que no cuenta) y los
// presupuestos de tiempo llevan holgura. Los de peso y peticiones son deterministas y van ajustados.
import { spawn } from 'node:child_process';
import { gzipSync } from 'node:zlib';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PORT = Number(process.env.PERF_PORT || 4699);
const RUNS = Number(process.env.RUNS || 3);
const HASH = process.env.HASH || '#/nba/picks';

// Línea base (2026-12-19, este script, Chromium headless, portada #/nba/picks con 24 tarjetas, servidor local sin
// compresión; mediana de 3 pasadas el «antes» y de 5 el «después»). Pesos en KB, tiempos en ms.
//   antes   = el árbol antes del bloque «offline, instalación y rendimiento» (service worker sin caché)
//   después = service worker con caché, fuentes sin bloquear el pintado y modulepreload de la portada completa
// La primera visita queda igual (dentro del ruido de ±150 ms; +14 KB de JS por pwa.js); la ganancia es la segunda visita,
// que ya no baja JS ni CSS ni espera los datos: pinta lo guardado y refresca detrás.
export const BASELINE = {
  antes: {
    primera: { jsKB: 148.7, cssKB: 95.3, peticiones: 53, dcl: 1698, fcp: 1312, partidos: 2526 },
    segunda: { jsKB: 148.7, cssKB: 93.8, peticiones: 60, peticionesRed: 51, dcl: 1656, fcp: 1484, partidos: 2151 },
  },
  despues: {
    primera: { jsKB: 163.1, cssKB: 98.9, peticiones: 55, redSinImagenes: 39, dcl: 1880, fcp: 1344, partidos: 2383 },
    segunda: { jsKB: 0, cssKB: 0, peticiones: 55, peticionesRed: 16, redSinImagenes: 0, dcl: 257, fcp: 180, partidos: 494 },
  },
};

// Presupuestos: si la medición pasa de aquí, el script falla. Pesos en KB transferidos (el servidor local no comprime:
// con gzip, como en Vercel, es cerca de un tercio). Peso y peticiones van ajustados (~+25 % sobre la línea base); los
// tiempos, con la red y la CPU frenadas, llevan holgura porque dependen de la máquina y de ESPN. redSinImagenes: lo que
// la página pide a la red sin contar imágenes (los escudos dependen de cuántos partidos haya ese día).
export const BUDGET = {
  primera: { jsKB: 200, cssKB: 125, redSinImagenes: 48, dcl: 3000, fcp: 2500, partidos: 4500 },
  segunda: { jsKB: 5, cssKB: 5, redSinImagenes: 4, dcl: 1200, fcp: 1000, partidos: 1800 },
};

// «4G rápida» de Lighthouse: 150 ms de latencia, 1,6 Mbps de bajada, 750 kbps de subida.
const NET = { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 };
const CPU = 4;

const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
const kb = (n) => Math.round(n / 102.4) / 10;

// Resumen de una carga a partir de lo que vio la red: { jsKB, cssKB, peticiones, … }.
export function summarize(reqs, times) {
  const sum = (f, k) => reqs.filter(f).reduce((a, r) => a + (r[k] || 0), 0);
  const is = (t) => (r) => r.type === t;
  const red = reqs.filter((r) => !r.fromSW && !r.fromCache);
  return {
    jsKB: kb(sum(is('Script'), 'bytes')), jsGzipKB: kb(sum(is('Script'), 'gzip')),
    cssKB: kb(sum(is('Stylesheet'), 'bytes')), cssGzipKB: kb(sum(is('Stylesheet'), 'gzip')),
    totalKB: kb(sum(() => true, 'bytes')),
    peticiones: reqs.length, peticionesRed: red.length, redSinImagenes: red.filter((r) => r.type !== 'Image').length,
    ...times,
  };
}

// Compara una medición con su presupuesto: lista de textos con lo que se pasó (vacía = todo en orden).
export function overBudget(measured, budget) {
  return Object.entries(budget).filter(([k, max]) => measured[k] > max).map(([k, max]) => `${k}: ${measured[k]} > ${max}`);
}

async function startServer() {
  if (process.env.BASE) return { base: process.env.BASE.replace(/\/$/, ''), stop: () => {} };
  const child = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), NODE_USE_ENV_PROXY: '1', SW_PROD: '1' }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((resolve, reject) => {
    child.stdout.on('data', (d) => String(d).includes('http://localhost') && resolve());
    child.on('exit', (code) => reject(new Error(`server.mjs salió con código ${code}`)));
    setTimeout(() => reject(new Error('server.mjs no arrancó en 10 s')), 10_000);
  });
  return { base: `http://localhost:${PORT}`, stop: () => child.kill() }; // SW_PROD: el service worker sirve el cascarón desde caché, como desplegado
}

// Una carga de la portada. sw: con service worker (la página ya se visitó antes en este contexto).
async function load(context, base, { throttle = true } = {}) {
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  if (throttle) {
    await cdp.send('Network.emulateNetworkConditions', NET);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
  }
  const reqs = new Map();
  cdp.on('Network.requestWillBeSent', (e) => { if (!e.request.url.startsWith('data:')) reqs.set(e.requestId, { url: e.request.url, type: e.type, bytes: 0 }); });
  cdp.on('Network.responseReceived', (e) => { const r = reqs.get(e.requestId); if (r) Object.assign(r, { type: e.type, fromSW: !!e.response.fromServiceWorker, fromCache: !!e.response.fromDiskCache, status: e.response.status }); });
  cdp.on('Network.loadingFinished', (e) => { const r = reqs.get(e.requestId); if (r) r.bytes = e.encodedDataLength; });
  const errors = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  // Lo que pesaría con gzip (Vercel comprime; el servidor local no): se comprime el cuerpo de cada JS y CSS propio.
  const bodies = [];
  page.on('response', (res) => {
    const t = res.request().resourceType();
    if ((t === 'script' || t === 'stylesheet') && res.url().startsWith(base)) bodies.push(res.body().then((b) => [res.url(), gzipSync(b).length]).catch(() => null));
  });
  const t0 = Date.now();
  await page.goto(`${base}/${HASH}`, { waitUntil: 'domcontentloaded' });
  // «Hasta ver partidos»: la vista quitó el esqueleto y pintó tarjetas de partido (o su aviso de que hoy no hay).
  await page.waitForFunction(() => {
    const v = document.querySelector('#view');
    return v && !v.querySelector('.skeleton') && v.querySelector('.pk-game, .empty, .error-box, .pk-record');
  }, null, { timeout: 60_000 });
  const partidos = Date.now() - t0;
  const state = await page.evaluate(() => ({
    dcl: Math.round(performance.getEntriesByType('navigation')[0].domContentLoadedEventEnd),
    fcp: Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? -1),
    tarjetas: document.querySelectorAll('#view .pk-game').length,
    error: document.querySelector('#view .error-box')?.textContent ?? null,
  }));
  await page.waitForLoadState('networkidle').catch(() => {});
  const gz = new Map((await Promise.all(bodies)).filter(Boolean));
  for (const r of reqs.values()) r.gzip = gz.get(r.url) ?? 0;
  const out = summarize([...reqs.values()], { ...state, partidos });
  out.errores = errors;
  out.porRed = [...reqs.values()].filter((r) => !r.fromSW && !r.fromCache).map((r) => `${r.type} ${r.url.replace(base, '')}`);
  await page.close();
  return out;
}

const medianOf = (runs) => Object.fromEntries(Object.keys(runs[0]).map((k) => [k, typeof runs[0][k] === 'number' ? median(runs.map((r) => r[k])) : runs[0][k]]));

async function main() {
  const { chromium, devices } = createRequire(import.meta.url)(process.env.PW ?? 'playwright');
  const server = await startServer();
  const browser = await chromium.launch();
  const fail = [];
  try {
    const profile = devices['Pixel 7'];
    // Calienta el servidor (caché de ESPN en memoria): esta carga no cuenta.
    const warm = await browser.newContext({ ...profile, serviceWorkers: 'block' });
    await load(warm, server.base, { throttle: false });
    await warm.close();

    const primera = [], segunda = [];
    for (let i = 0; i < RUNS; i++) {
      const cold = await browser.newContext({ ...profile, serviceWorkers: 'block' });
      primera.push(await load(cold, server.base));
      await cold.close();

      // Segunda visita: misma persona, el service worker ya quedó instalado en la primera (que aquí no se mide).
      const ctx = await browser.newContext({ ...profile });
      const first = await ctx.newPage();
      await first.goto(`${server.base}/${HASH}`);
      await first.waitForFunction(() => !document.querySelector('#view .skeleton'), null, { timeout: 60_000 });
      await first.evaluate(() => navigator.serviceWorker?.ready.then(() => new Promise((r) => setTimeout(r, 1500)))); // deja terminar el precache
      await first.close();
      segunda.push(await load(ctx, server.base));
      await ctx.close();
    }
    const res = { primera: medianOf(primera), segunda: medianOf(segunda) };
    const row = (name, m) => console.log(`${name.padEnd(16)} JS ${String(m.jsKB).padStart(6)} KB (gzip ~${m.jsGzipKB}) · CSS ${String(m.cssKB).padStart(5)} KB (gzip ~${m.cssGzipKB}) · total ${m.totalKB} KB · ${m.peticiones} peticiones (${m.peticionesRed} por red, ${m.redSinImagenes} sin contar imágenes) · DCL ${m.dcl} ms · FCP ${m.fcp} ms · partidos ${m.partidos} ms · ${m.tarjetas} tarjetas`);
    console.log(`Portada ${HASH} · Pixel 7 · red 4G rápida · CPU ${CPU}× · mediana de ${RUNS}`);
    row('Primera visita', res.primera);
    row('Segunda visita', res.segunda);
    for (const k of ['primera', 'segunda']) {
      for (const e of res[k].errores) fail.push(`${k}: error de JS en la página: ${e}`);
      if (res[k].error) fail.push(`${k}: la vista mostró un error: ${res[k].error}`);
      for (const f of overBudget(res[k], BUDGET[k])) fail.push(`${k} · ${f}`);
    }
    if (process.env.JSON) console.log(JSON.stringify(res, null, 2)); // incluye porRed: qué pidió cada visita a la red
  } finally {
    await browser.close();
    server.stop();
  }
  if (fail.length) {
    console.error(`\nFuera de presupuesto:\n${fail.map((f) => `  ✗ ${f}`).join('\n')}`);
    process.exit(1);
  }
  console.log('\nDentro del presupuesto.');
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
