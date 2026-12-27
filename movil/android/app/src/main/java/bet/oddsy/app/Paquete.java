package bet.oddsy.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.res.AssetManager;
import android.os.SystemClock;
import com.getcapacitor.Logger;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Las pantallas de la app. Vienen dentro del APK y se ponen al día solas: cada publicación de la web deja un /app.json con
 * la huella de sus archivos; aquí se bajan por detrás los que cambiaron, se revisan y entran la próxima vez que se abra la
 * app. Nunca se mezclan dos versiones, y si una nueva no logra abrir se vuelve a la que viene en el APK.
 *
 * files/web/<version>/  app.json + solo los archivos distintos a los del APK
 */
class Paquete {

    private static final int NATIVA = 1; // lo que esta app sabe hacer; una web que pida más espera a que se actualice el APK
    private static final int INTENTOS = 3;
    private static final long CADA_MS = 30 * 60_000;
    private static final String CARPETA = "public";

    private static final ExecutorService FONDO = Executors.newSingleThreadExecutor();
    private static long ultima = -CADA_MS;

    /** Una versión: sus huellas y la carpeta con lo que cambió (null: tal cual viene en el APK). Inmutable. */
    private static final class Version {

        final String v, csp;
        final long en;
        final int nativa;
        final File dir;
        final Map<String, String> archivos = new HashMap<>();

        Version(JSONObject j, File dir) throws JSONException {
            this.dir = dir;
            v = j.getString("v");
            en = j.getLong("en");
            nativa = j.optInt("nativa", 1);
            csp = j.optString("csp", "");
            if (!v.matches("[0-9a-f]{8,64}")) throw new JSONException("versión rara");
            JSONObject a = j.getJSONObject("archivos");
            for (Iterator<String> i = a.keys(); i.hasNext(); ) {
                String f = i.next();
                if (!f.matches("[\\w.@-]+(/[\\w.@-]+)*") || f.contains("..")) throw new JSONException("archivo raro: " + f);
                archivos.put(f, a.getString(f));
            }
        }
    }

    private final AssetManager apk;
    private final SharedPreferences notas;
    private final File raiz;
    private final String binario;
    private final Version empacada;
    private volatile Version puesta;

    Paquete(Context c) {
        apk = c.getAssets();
        notas = c.getSharedPreferences("oddsy.web", Context.MODE_PRIVATE);
        raiz = new File(c.getFilesDir(), "web");
        binario = String.valueOf(BuildConfig.VERSION_CODE);
        try (InputStream s = apk.open(CARPETA + "/app.json")) {
            empacada = new Version(new JSONObject(new String(todo(s), StandardCharsets.UTF_8)), null);
        } catch (IOException | JSONException e) {
            throw new IllegalStateException("El APK salió sin pantallas (movil/prepara.mjs)", e);
        }
        puesta = empacada;
    }

    /** Escoge con qué versión se abre. true si cambió. */
    boolean elige() {
        String antes = puesta.v, v = notas.getString("v", "");
        Version bajada = null;
        // Lo bajado se apoya en los archivos del APK: con un APK nuevo ya no sirve.
        if (!v.isEmpty() && binario.equals(notas.getString("apk", ""))) {
            int intentos = notas.getInt("intentos", 0);
            if (intentos >= INTENTOS) notas.edit().putString("mala", v).apply();
            else {
                bajada = lee(new File(raiz, v));
                if (bajada != null && bajada.en <= empacada.en) bajada = null;
                if (bajada != null) notas.edit().putInt("intentos", intentos + 1).commit(); // antes de abrir: si se cierra sola, ya quedó contado
            }
        }
        if (bajada == null && !v.isEmpty()) notas.edit().remove("v").remove("intentos").apply();
        puesta = bajada != null ? bajada : empacada;
        limpia();
        return !antes.equals(puesta.v);
    }

    /** La versión puesta abrió bien. */
    void sirvio() {
        if (puesta.dir != null) notas.edit().putInt("intentos", 0).apply();
    }

    String version() {
        return puesta.v;
    }

    String csp() {
        return puesta.csp;
    }

    boolean tiene(String archivo) {
        return puesta.archivos.containsKey(archivo);
    }

    InputStream abre(String archivo) throws IOException {
        Version p = puesta;
        File f = p.dir == null ? null : new File(p.dir, archivo);
        return f != null && f.isFile() ? new FileInputStream(f) : apk.open(CARPETA + "/" + archivo);
    }

    /** Busca una publicación más nueva y la deja lista para la próxima vez. */
    void busca() {
        long ya = SystemClock.elapsedRealtime();
        if (ya - ultima < CADA_MS) return;
        ultima = ya;
        FONDO.execute(() -> {
            try {
                baja();
            } catch (IOException | JSONException | RuntimeException e) {
                Logger.debug("Oddsy", "Sin versión nueva: " + e.getMessage()); // sin red o a medias: se intenta en la próxima
            }
        });
    }

    private void baja() throws IOException, JSONException {
        byte[] texto = trae("app.json", 1 << 20);
        Version n = new Version(new JSONObject(new String(texto, StandardCharsets.UTF_8)), new File(raiz, "bajando"));
        String lista = binario.equals(notas.getString("apk", "")) ? notas.getString("v", "") : "";
        if (n.nativa > NATIVA || n.v.equals(puesta.v) || n.v.equals(lista) || n.v.equals(notas.getString("mala", "")) || n.en <= puesta.en || n.en <= empacada.en) return;
        borra(n.dir);
        JSONObject huellas = new JSONObject();
        for (Map.Entry<String, String> a : n.archivos.entrySet()) {
            String f = a.getKey(), huella = a.getValue();
            if (!huella.equals(empacada.archivos.get(f))) {
                if (f.startsWith("v2/video/")) continue; // pesan: los nuevos se ven por la red, no se bajan sin preguntar
                byte[] d = reciclada(f, huella);
                if (d == null) d = trae(f, 8 << 20);
                if (!huella.equals(huella(d))) throw new IOException("huella distinta en " + f); // la web se está publicando ahora mismo
                File donde = new File(n.dir, f);
                if (!donde.getParentFile().isDirectory() && !donde.getParentFile().mkdirs()) throw new IOException("sin espacio");
                try (FileOutputStream s = new FileOutputStream(donde)) {
                    s.write(d);
                }
            }
            huellas.put(f, huella);
        }
        if (!huellas.has("index.html")) throw new IOException("versión incompleta");
        JSONObject j = new JSONObject().put("v", n.v).put("en", n.en).put("nativa", n.nativa).put("csp", n.csp).put("archivos", huellas);
        if (!n.dir.isDirectory() && !n.dir.mkdirs()) throw new IOException("sin espacio");
        try (FileOutputStream s = new FileOutputStream(new File(n.dir, "app.json"))) {
            s.write(j.toString().getBytes(StandardCharsets.UTF_8));
            s.getFD().sync();
        }
        File destino = new File(raiz, n.v);
        borra(destino);
        if (!n.dir.renameTo(destino)) throw new IOException("no se pudo guardar");
        notas.edit().putString("v", n.v).putString("apk", binario).putInt("intentos", 0).commit();
        Logger.debug("Oddsy", "Versión " + n.v + " lista para la próxima vez");
    }

    /** El mismo archivo de la versión que está puesta, si no cambió. */
    private byte[] reciclada(String f, String huella) throws IOException {
        if (puesta.dir == null || !huella.equals(puesta.archivos.get(f))) return null;
        try (InputStream s = abre(f)) {
            byte[] d = todo(s);
            return huella.equals(huella(d)) ? d : null;
        }
    }

    private static byte[] trae(String f, int tope) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(Rutas.BASE + "/" + f).openConnection();
        try {
            c.setConnectTimeout(15_000);
            c.setReadTimeout(20_000);
            c.setUseCaches(false);
            c.setInstanceFollowRedirects(false);
            c.setRequestProperty("Cache-Control", "no-cache");
            if (c.getResponseCode() != 200) throw new IOException(f + ": " + c.getResponseCode());
            try (InputStream s = c.getInputStream()) {
                byte[] d = todo(s, tope);
                if (d == null) throw new IOException(f + ": muy grande");
                return d;
            }
        } finally {
            c.disconnect();
        }
    }

    private static Version lee(File dir) {
        try (InputStream s = new FileInputStream(new File(dir, "app.json"))) {
            return new Version(new JSONObject(new String(todo(s), StandardCharsets.UTF_8)), dir);
        } catch (IOException | JSONException e) {
            return null;
        }
    }

    private void limpia() {
        String guarda = notas.getString("v", "");
        File usa = puesta.dir;
        FONDO.execute(() -> {
            File[] hay = raiz.listFiles();
            if (hay != null) for (File f : hay) if (!f.getName().equals(guarda) && !f.equals(usa)) borra(f);
        });
    }

    private static void borra(File f) {
        File[] dentro = f.listFiles();
        if (dentro != null) for (File x : dentro) borra(x);
        f.delete();
    }

    private static byte[] todo(InputStream s) throws IOException {
        return todo(s, Integer.MAX_VALUE);
    }

    private static byte[] todo(InputStream s, int tope) throws IOException {
        ByteArrayOutputStream o = new ByteArrayOutputStream(Math.max(8192, s.available()));
        byte[] b = new byte[16384];
        for (int n; (n = s.read(b)) > 0; ) {
            o.write(b, 0, n);
            if (o.size() > tope) return null;
        }
        return o.toByteArray();
    }

    private static String huella(byte[] d) {
        try {
            StringBuilder t = new StringBuilder(64);
            for (byte b : MessageDigest.getInstance("SHA-256").digest(d)) t.append(Character.forDigit((b >> 4) & 15, 16)).append(Character.forDigit(b & 15, 16));
            return t.toString();
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    /** '/' → index.html, sin la barra del comienzo. */
    static String archivo(String ruta) {
        return ruta.isEmpty() || ruta.equals("/") ? "index.html" : ruta.substring(1);
    }

    static String tipo(String f) {
        switch (f.substring(f.lastIndexOf('.') + 1)) {
            case "html": return "text/html";
            case "js": return "text/javascript";
            case "css": return "text/css";
            case "json": return "application/json";
            case "webmanifest": return "application/manifest+json";
            case "svg": return "image/svg+xml";
            case "png": return "image/png";
            case "jpg": return "image/jpeg";
            case "webp": return "image/webp";
            case "woff2": return "font/woff2";
            case "mp4": return "video/mp4";
            case "txt": return "text/plain";
            default: return "application/octet-stream";
        }
    }
}
