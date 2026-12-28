// Antes de medir, Lighthouse CI corre esto en el mismo navegador (lighthouserc.json): confirma la edad como lo haría una persona,
// para medir «Hoy» y no la bienvenida. Lighthouse borra las cachés y el service worker entre medidas, pero no el localStorage.
module.exports = async (navegador, { url }) => {
  const pagina = await navegador.newPage();
  await pagina.goto(new URL('/offline.html', url).href);
  await pagina.evaluate(() => localStorage.setItem('oddsy2', JSON.stringify({ mayor: true, bienvenida: true })));
  await pagina.close();
};
