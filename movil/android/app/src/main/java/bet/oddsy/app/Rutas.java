package bet.oddsy.app;

import android.net.Uri;

/** Qué direcciones son nuestras y a dónde van. */
final class Rutas {

    static final String HOST = "oddsybet.vercel.app", BASE = "https://" + HOST;
    static final String VUELTA = "/api/auth/callback/app";

    private Rutas() {}

    static boolean nuestra(Uri u) {
        return u != null && "https".equals(u.getScheme()) && HOST.equalsIgnoreCase(u.getHost()) && (u.getPort() == -1 || u.getPort() == 443);
    }

    /** Lo que siempre contesta el servidor: los datos y las tarjetas para compartir. */
    static boolean delServidor(String ruta) {
        return ruta.startsWith("/api/") || ruta.startsWith("/p/");
    }

    /** De un enlace que abrió la app solo se acepta la vuelta de la cuenta; cualquier otra cosa se ignora. */
    static Uri vuelta(Uri u) {
        if (u == null || u.isOpaque()) return null;
        boolean web = nuestra(u) && VUELTA.equals(u.getPath()), propio = "oddsybet".equals(u.getScheme()) && "entrar".equals(u.getHost());
        return web || propio ? Uri.parse(BASE + VUELTA).buildUpon().encodedQuery(u.getEncodedQuery()).build() : null;
    }
}
