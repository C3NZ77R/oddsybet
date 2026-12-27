package bet.oddsy.app;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import androidx.browser.customtabs.CustomTabColorSchemeParams;
import androidx.browser.customtabs.CustomTabsIntent;

/** Abre lo que no es de Oddsy: en su propia app si está instalada (Betano, WhatsApp) y, si no, en una pestaña encima de la app. */
final class Afuera {

    private Afuera() {}

    static void abre(Activity de, Uri u) {
        String esquema = u.getScheme() == null ? "" : u.getScheme();
        boolean web = esquema.equals("https") || esquema.equals("http");
        // El ingreso (Google, por Supabase) va siempre en la pestaña: Google no deja entrar desde un WebView.
        if (web && u.getHost() != null && u.getHost().endsWith(".supabase.co")) {
            pestana(de, u);
            return;
        }
        if (!web && !esquema.matches("mailto|tel|sms|whatsapp|market|geo")) return; // nada de intent:// ni esquemas raros desde una página
        Intent ver = new Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE);
        if (web && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) ver.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_REQUIRE_NON_BROWSER);
        else if (web) {
            pestana(de, u);
            return;
        }
        try {
            de.startActivity(ver);
        } catch (ActivityNotFoundException | SecurityException e) {
            if (web) pestana(de, u);
        }
    }

    static void pestana(Activity de, Uri u) {
        CustomTabColorSchemeParams negro = new CustomTabColorSchemeParams.Builder().setToolbarColor(0xFF000000).setNavigationBarColor(0xFF000000).build();
        CustomTabsIntent pestana = new CustomTabsIntent.Builder().setShowTitle(true).setDefaultColorSchemeParams(negro).setShareState(CustomTabsIntent.SHARE_STATE_OFF).build();
        try {
            pestana.launchUrl(de, u);
        } catch (ActivityNotFoundException e) {
            android.widget.Toast.makeText(de, "Instala un navegador para abrir esto", android.widget.Toast.LENGTH_LONG).show();
        }
    }
}
