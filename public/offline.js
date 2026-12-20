// Página sin conexión: vuelve al inicio al tocar Reintentar o en cuanto regresa la red.
document.getElementById('retry').addEventListener('click', () => location.replace('/'));
addEventListener('online', () => location.replace('/'));
