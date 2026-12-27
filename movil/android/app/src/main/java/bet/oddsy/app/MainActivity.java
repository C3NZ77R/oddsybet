package bet.oddsy.app;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewGroup.LayoutParams;
import android.webkit.CookieManager;
import android.webkit.WebView;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.window.SplashScreenView;
import androidx.activity.EdgeToEdge;
import androidx.core.splashscreen.SplashScreen;
import androidx.core.splashscreen.SplashScreenViewProvider;
import com.getcapacitor.BridgeActivity;

/**
 * La app: las pantallas viajan dentro del APK (o en la última versión que bajó Paquete) y solo los datos van a la red.
 * La dirección es la misma de la web (https://oddsybet.vercel.app), así que la cuenta y las cookies son las mismas.
 */
public class MainActivity extends BridgeActivity {

    private static final long MAXIMO_LOGO_MS = 4000; // si algo falla, el logo no se queda para siempre
    private static final long REPOSO_MS = 20 * 60_000;

    private Paquete paquete;
    private View tapa;
    private long seFue;

    @Override
    protected void onCreate(Bundle guardado) {
        SplashScreen.installSplashScreen(this).setOnExitAnimationListener(SplashScreenViewProvider::remove);
        paquete = new Paquete(this);
        paquete.elige();
        registerPlugin(OddsyPlugin.class);
        super.onCreate(guardado);
        EdgeToEdge.enable(this);
        if (bridge == null) return; // celular sin WebView: BridgeActivity ya muestra el aviso
        bridge.setWebViewClient(new Navegador(bridge, paquete));
        tapa();
    }

    /**
     * El mismo logo del arranque, encima de la página hasta que esté dibujada. No se le pide al sistema que lo deje más tiempo
     * (setKeepOnScreenCondition) porque eso frena el dibujo de toda la ventana: al quitarlo se veía un momento en blanco.
     */
    private void tapa() {
        ImageView aro = new ImageView(this);
        aro.setImageResource(R.drawable.logo_arranque);
        int lado = Math.round(288 * getResources().getDisplayMetrics().density); // lo que mide el ícono en el arranque de Android
        FrameLayout f = new FrameLayout(this);
        f.setBackgroundResource(R.color.fondo);
        f.setClickable(true); // los toques no pasan a la página que todavía no se ve
        f.addView(aro, new FrameLayout.LayoutParams(lado, lado, Gravity.CENTER));
        // Según el WebView, Capacitor le deja a la ventana el espacio de la hora y de los gestos: el aro se centra en la pantalla
        // completa, donde lo puso Android, para que no dé un salto.
        ViewGroup ventana = (ViewGroup) getWindow().getDecorView();
        f.addOnLayoutChangeListener((v, izq, arriba, der, abajo, a, b, c, d) -> aro.setTranslationY((ventana.getHeight() - arriba - abajo) / 2f));
        ventana.addView(f, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT));
        // Al terminar el arranque, Android pone un momento su propia copia del logo, ya corrida: debajo está este, que es igual.
        ventana.setOnHierarchyChangeListener(new ViewGroup.OnHierarchyChangeListener() {
            @Override
            public void onChildViewAdded(View padre, View hija) {
                if (Build.VERSION.SDK_INT >= 31 && hija instanceof SplashScreenView) hija.setAlpha(0);
            }

            @Override
            public void onChildViewRemoved(View padre, View hija) {}
        });
        tapa = f;
        f.postDelayed(this::destapa, MAXIMO_LOGO_MS);
    }

    private void destapa() {
        if (tapa == null) return;
        View t = tapa;
        tapa = null;
        t.animate().alpha(0).setDuration(140).withEndAction(() -> ((ViewGroup) t.getParent()).removeView(t));
    }

    /** También la llama BridgeActivity al arrancar, con el enlace que abrió la app. */
    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        abre(intent);
    }

    /** La vuelta de Google o del enlace del correo (App Link u oddsybet://): la carga el WebView, que tiene la otra mitad (PKCE). */
    private void abre(Intent intent) {
        if (bridge == null || intent == null || !Intent.ACTION_VIEW.equals(intent.getAction())) return;
        if ((intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return; // abierta desde recientes: ese enlace ya se usó
        Uri destino = Rutas.vuelta(intent.getData());
        intent.setData(null);
        if (destino != null) bridge.getWebView().post(() -> bridge.getWebView().loadUrl(destino.toString()));
    }

    /** La página ya pintó (OddsyPlugin.lista): se quita el logo, esta versión queda como buena y se busca una más nueva. */
    void lista() {
        bridge.getWebView().postVisualStateCallback(0, new WebView.VisualStateCallback() {
            @Override
            public void onComplete(long id) {
                bridge.getWebView().postOnAnimation(MainActivity.this::destapa);
            }
        });
        paquete.sirvio();
        paquete.busca();
    }

    Paquete paquete() {
        return paquete;
    }

    @Override
    public void onStop() {
        super.onStop();
        seFue = SystemClock.elapsedRealtime();
        if (bridge != null) CookieManager.getInstance().flush(); // la sesión recién abierta queda en el disco aunque Android cierre la app
    }

    @Override
    public void onStart() {
        super.onStart();
        if (bridge == null || seFue == 0) return;
        // Tras un buen rato por fuera entra la versión que ya bajó; antes no, para no borrar lo que la persona estaba haciendo.
        if (SystemClock.elapsedRealtime() - seFue > REPOSO_MS && paquete.elige()) bridge.getWebView().reload();
        else paquete.busca();
    }
}
