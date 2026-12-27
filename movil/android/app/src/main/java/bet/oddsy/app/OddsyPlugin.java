package bet.oddsy.app;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/** Lo que la página (public/v2/js/nativa.js) le pide a la app. */
@CapacitorPlugin(name = "Oddsy")
public class OddsyPlugin extends Plugin {

    /** La primera pantalla ya se ve. */
    @PluginMethod
    public void lista(PluginCall c) {
        getActivity().runOnUiThread(() -> ((MainActivity) getActivity()).lista());
        c.resolve(new JSObject().put("version", BuildConfig.VERSION_NAME).put("web", ((MainActivity) getActivity()).paquete().version()));
    }

    /** Una página nuestra (Términos) encima de la app, sin perder lo que la persona estaba llenando. */
    @PluginMethod
    public void abre(PluginCall c) {
        Uri u = Uri.parse(c.getString("url", ""));
        if (!Rutas.nuestra(u)) {
            c.reject("Dirección no válida");
            return;
        }
        getActivity().runOnUiThread(() -> Afuera.pestana(getActivity(), u));
        c.resolve();
    }

    /** Guarda un texto como archivo donde la persona elija. Sin permisos: lo hace el selector de Android. */
    @PluginMethod
    public void guarda(PluginCall c) {
        if (c.getString("nombre") == null || c.getString("texto") == null) {
            c.reject("Falta el archivo");
            return;
        }
        Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType(c.getString("tipo", "application/json")).putExtra(Intent.EXTRA_TITLE, c.getString("nombre"));
        startActivityForResult(c, i, "guardado");
    }

    @ActivityCallback
    private void guardado(PluginCall c, ActivityResult r) {
        if (c == null) return;
        Uri donde = r.getResultCode() == Activity.RESULT_OK && r.getData() != null ? r.getData().getData() : null;
        if (donde == null) {
            c.resolve(new JSObject().put("ok", false));
            return;
        }
        try (OutputStream s = getContext().getContentResolver().openOutputStream(donde, "wt")) {
            if (s == null) throw new IOException("sin salida");
            s.write(c.getString("texto", "").getBytes(StandardCharsets.UTF_8));
            c.resolve(new JSObject().put("ok", true));
        } catch (IOException e) {
            c.reject("No se pudo guardar el archivo");
        }
    }
}
