// Vercel: el catch-all de api/ no atrapa rutas anidadas; esta cubre /api/live/* (En vivo por SSE).
export { handler as default } from '../../server.mjs';
