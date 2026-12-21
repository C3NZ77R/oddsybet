// Vercel: el catch-all de api/ no atrapa rutas anidadas; esta cubre /api/v2/* (la API con la respuesta compacta).
export { app as default } from '../../server.mjs';
