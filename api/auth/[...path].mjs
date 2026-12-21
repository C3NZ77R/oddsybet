// Vercel: el catch-all de api/ no atrapa rutas anidadas; esta cubre /api/auth/* (cuentas, lib/auth.mjs).
export { app as default } from '../../server.mjs';
