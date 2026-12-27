package bet.oddsy.app;

import android.net.Uri;
import android.webkit.ServiceWorkerClient;
import android.webkit.ServiceWorkerController;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;

/** Reparte lo que pide la página: las pantallas salen del celular, los datos de la red y lo de afuera abre en su sitio. */
class Navegador extends BridgeWebViewClient {

    private final Bridge puente;
    private final Paquete paquete;

    Navegador(Bridge puente, Paquete paquete) {
        super(puente);
        this.puente = puente;
        this.paquete = paquete;
        // La app no usa el service worker de la web: aquí las pantallas ya están en el celular y serían dos copias distintas.
        ServiceWorkerController.getInstance().setServiceWorkerClient(new ServiceWorkerClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebResourceRequest pedido) {
                return noEsta();
            }
        });
    }

    @Override
    public WebResourceResponse shouldInterceptRequest(WebView vista, WebResourceRequest pedido) {
        Uri u = pedido.getUrl();
        String ruta = u.getPath();
        if (!Rutas.nuestra(u) || ruta == null || ruta.startsWith("/_capacitor_")) return super.shouldInterceptRequest(vista, pedido);
        if (Rutas.delServidor(ruta) || !"GET".equals(pedido.getMethod())) return null;
        if ("/sw.js".equals(ruta)) return noEsta();
        String archivo = Paquete.archivo(ruta);
        if (!paquete.tiene(archivo)) return null; // no viaja en la app (anuncio.html): a la red
        try {
            return responde(archivo, paquete.abre(archivo), rango(pedido));
        } catch (IOException e) {
            return null;
        }
    }

    private WebResourceResponse responde(String archivo, InputStream datos, String rango) throws IOException {
        Map<String, String> cabeceras = new HashMap<>();
        cabeceras.put("Cache-Control", "no-cache");
        cabeceras.put("X-Content-Type-Options", "nosniff");
        if (archivo.endsWith(".html") && !paquete.csp().isEmpty()) cabeceras.put("Content-Security-Policy", paquete.csp());
        String tipo = Paquete.tipo(archivo), letras = tipo.startsWith("text/") || tipo.endsWith("json") || tipo.endsWith("xml") ? "utf-8" : null;
        if (rango == null) return new WebResourceResponse(tipo, letras, 200, "OK", cabeceras, datos);
        // Los videos se piden por trozos. El WebView salta solo hasta el comienzo del trozo y manda de ahí al final.
        int total = datos.available();
        cabeceras.put("Accept-Ranges", "bytes");
        cabeceras.put("Content-Range", "bytes " + rango + "-" + (total - 1) + "/" + total);
        return new WebResourceResponse(tipo, letras, 206, "Partial Content", cabeceras, datos);
    }

    /** Desde qué byte se pide, o null si se pide completo. */
    private static String rango(WebResourceRequest pedido) {
        for (Map.Entry<String, String> c : pedido.getRequestHeaders().entrySet()) {
            if ("range".equalsIgnoreCase(c.getKey()) && c.getValue().matches("bytes=\\d+-\\d*")) return c.getValue().replaceAll("^bytes=|-\\d*$", "");
        }
        return null;
    }

    private static WebResourceResponse noEsta() {
        return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", new HashMap<>(), new ByteArrayInputStream(new byte[0]));
    }

    @Override
    public boolean shouldOverrideUrlLoading(WebView vista, WebResourceRequest pedido) {
        Uri u = pedido.getUrl();
        if (Rutas.nuestra(u)) {
            String ruta = u.getPath() == null ? "/" : u.getPath();
            // El WebView no consulta shouldInterceptRequest en las redirecciones: la vuelta del ingreso (302 a /#entrar-listo)
            // traería la página de la red. Se carga de nuevo; el ?de=cuenta obliga a una carga completa, con la sesión ya puesta.
            if (pedido.isRedirect() && pedido.isForMainFrame() && !Rutas.delServidor(ruta) && paquete.tiene(Paquete.archivo(ruta))) {
                vista.loadUrl(u.buildUpon().clearQuery().appendQueryParameter("de", "cuenta").build().toString());
                return true;
            }
            return false;
        }
        if ("blob".equals(u.getScheme()) || "data".equals(u.getScheme()) || "about".equals(u.getScheme())) return false;
        if (pedido.isForMainFrame()) Afuera.abre(puente.getActivity(), u);
        return pedido.isForMainFrame();
    }

    @Override
    public void onReceivedError(WebView vista, WebResourceRequest pedido, WebResourceError error) {
        super.onReceivedError(vista, pedido, error);
        // Sin internet al tocar «Seguir con Google»: nuestra página, no la del navegador.
        if (pedido.isForMainFrame() && paquete.tiene("offline.html")) vista.loadUrl(Rutas.BASE + "/offline.html");
    }
}
