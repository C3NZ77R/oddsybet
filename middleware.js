// Routing Middleware de Vercel: corre antes de la caché de la CDN en cada /api/. Sin sesión válida (lib/gate.mjs) responde
// 401/403 aquí mismo, así una respuesta guardada en la CDN (picks, mercados, props) nunca sale a quien no inició sesión.
// Si pasa, el pedido sigue igual (cabecera x-middleware-next, lo mismo que next() de @vercel/functions, sin la dependencia).
import { createGate, SECURITY_HEADERS } from './lib/gate.mjs';

export const config = { matcher: '/api/:path*' };

let gate;
export default async function middleware(request) {
  gate ??= createGate();
  const url = new URL(request.url);
  const denied = await gate({ method: request.method, pathname: url.pathname, headers: request.headers });
  if (!denied) return new Response(null, { headers: { 'x-middleware-next': '1' } });
  return new Response(JSON.stringify(denied.body), {
    status: denied.status,
    headers: { ...SECURITY_HEADERS, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}
