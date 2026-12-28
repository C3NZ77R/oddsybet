// La hoja de cada pantalla. index.html solo trae el núcleo (css/v2.<huella>.css): lo que se ve al abrir y las piezas que salen
// en cualquier parte. Lo de cada pantalla baja con ella:
//   await estilo('partido') → lista cuando sus hojas ya están puestas. Lanza { red: true } si no bajaron.
// HOJAS lo llena scripts/build.mjs, en el orden de la cascada: { '/css/v2-partido.<huella>.css': ['partido'], … }. Vacío, en
// desarrollo: ahí index.html trae todas las hojas y no hay nada que esperar.
const HOJAS = {};

const orden = Object.keys(HOJAS), puestas = new Map();
// Tras publicar otra versión, la hoja con la huella de antes ya no está en el servidor; la suelta sí, en todas las versiones.
const suelta = (href) => href.replace(/^\/css\/v2-(\w+)\.\w+\.css$/, '/v2/css/$1.css');

function enlaza(href, clave) {
  return new Promise((si, no) => {
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; l.dataset.hoja = clave;
    l.onload = () => si(); l.onerror = () => { l.remove(); no(new Error(href)); };
    // Cada una en su sitio de la cascada, no en el orden en que se visitaron las pantallas.
    const sigue = [...document.head.querySelectorAll('link[data-hoja]')].find((x) => orden.indexOf(x.dataset.hoja) > orden.indexOf(clave));
    if (sigue) sigue.before(l); else document.head.append(l);
  });
}
function pon(href) {
  if (!puestas.has(href)) puestas.set(href, enlaza(href, href).catch(() => enlaza(suelta(href), href)).catch(() => {
    puestas.delete(href); // al reintentar se pide otra vez
    throw Object.assign(new Error('No pudimos cargar esta pantalla. Revisa tu internet e intenta de nuevo.'), { red: true });
  }));
  return puestas.get(href);
}
/** Las hojas de una pantalla (nombre de js/pantallas). Lo que va en el núcleo resuelve de inmediato. */
export const estilo = async (pantalla) => { await Promise.all(orden.filter((href) => HOJAS[href].includes(pantalla)).map(pon)); };
