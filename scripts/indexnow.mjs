// Avisa a Bing, Yandex y los demás de IndexNow que hay páginas nuevas (Google no participa: a él le basta el sitemap de
// Search Console). Lee el sitemap publicado y manda todas las direcciones. Correr después de publicar un cambio grande:
//   node scripts/indexnow.mjs https://oddsybet.vercel.app
// La clave es pública a propósito: el archivo public/<clave>.txt demuestra que el sitio es nuestro.
const KEY = 'e2c5d5e87f4f3afe5ce5ac0e3f310c93', sitio = new URL(process.argv[2] ?? 'https://oddsybet.vercel.app');
const mapa = await fetch(new URL('/sitemap.xml', sitio)).then((r) => { if (!r.ok) throw new Error(`El sitemap respondió ${r.status}`); return r.text(); });
const urlList = [...mapa.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].replaceAll('&amp;', '&'));
const r = await fetch('https://api.indexnow.org/indexnow', { method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify({ host: sitio.host, key: KEY, keyLocation: new URL(`/${KEY}.txt`, sitio).href, urlList }) });
console.log(`IndexNow: ${urlList.length} direcciones, respuesta ${r.status}${r.ok ? '' : ` ${await r.text()}`}`);
if (!r.ok) process.exitCode = 1;
