// Registro del service worker al cargar y no solo al activar avisos: así el celular puede instalar Oddsy, abrir sin
// conexión y recibir pantallazos compartidos. Script clásico aparte (la CSP no deja scripts en línea) y sin depender de
// app.js: si un módulo falla, la app igual queda instalable.
navigator.serviceWorker?.register('/sw.js').catch(() => {});
