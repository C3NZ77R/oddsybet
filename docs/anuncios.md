# Anuncios con premio («ve un anuncio y gana 30 gemas»)

Un solo lugar en toda la web: la tarjeta en Gemas, que abre `/anuncio.html`. Máximo 3 por persona y por día (`lib/cuenta/premios.mjs`). Sin las tres variables no aparece nada.

## Prenderlo

1. El dueño crea la cuenta de publisher en ayeT-Studios y espera la aprobación del sitio. Antes, preguntarles por escrito si aceptan una web de pronósticos deportivos en Colombia, y pedir que bloqueen casinos y apuestas sin permiso de Coljuegos y contenido para adultos.
2. En su panel: placement tipo **Website** con un AdSlot **Rewarded Video**, «Send S2S Callbacks» activado y esta Callback URL:
   `https://oddsybet.vercel.app/api/cuenta/anuncio-visto?transaction_id={transaction_id}&external_identifier={external_identifier}&payout_usd={payout_usd}`
3. Copiar las líneas de su pestaña ads.txt a `public/ads.txt`, y en el mismo cambio aplicar los textos legales ya escritos: `git apply docs/anuncios-legales.patch`. Cambia la versión de la política, así que cada persona la acepta otra vez al entrar. Una prueba no deja desplegar lo uno sin lo otro.
4. Variables en Vercel (Production): `AYET_PLACEMENT` (número), `AYET_ADSLOT` (nombre del AdSlot), `AYET_API_KEY` (secreta). Volver a desplegar.
5. El plan Hobby de Vercel es solo para uso no comercial: pasar a Pro antes de cobrar por publicidad.

Apagarlo: borrar cualquiera de las tres variables y volver a desplegar.

## Cobrar

El pago se configura en la cuenta de ayeT-Studios, nunca en Oddsy. Leído el 26 de diciembre de 2026 en sus [condiciones](https://www.ayetstudios.com/publisher-terms) y su [ayuda](https://docs.ayetstudios.com/v/product-docs/dashboard-setup/account/payments-and-billing):

- **Registro** (<https://www.ayetstudios.com/account/login/register-publisher>): Account Type «Publisher», Contact Details «Person» o «Business», nombre, dirección, país y «VAT No.». Las condiciones (2.1) piden número de identificación tributaria: en Colombia, el NIT del RUT. Confirmar con ellos qué aceptan de una persona natural.
- **Dónde se pone el pago:** Account Settings → Billing Setting → «Payout Method and Currency» → «Update Billing Information».
- **Medios:** la ayuda nombra PayPal y las condiciones (5.1) hablan de transferencia a cuenta bancaria, con el costo a cargo de quien cobra. La lista completa solo se ve con la cuenta abierta.
- **Mínimo:** la ayuda dice US$25 por PayPal; las condiciones dicen US$100, y que lo que no llegue se paga al cierre del año. Preguntar cuál vale.
- **Cuándo:** se cierra por mes y pagan dentro de los 30 días siguientes, en dólares.
- **Nunca** ver anuncios propios para sumar ni pedirle a la gente que los vea por ayudar: lo tratan como fraude y retienen el pago (5.6).

## Cómo funciona

- El navegador nunca decide las gemas. ayeT llama a `GET /api/cuenta/anuncio-visto` con la cabecera `X-Ayetstudios-Security-Hash` (HMAC-SHA256 de los parámetros con la API key). Con firma buena suma 30 gemas, una vez por `transaction_id`.
- En `oddsy_gems` van con motivo `video` y ref `anuncio:<transaction_id>`: no hizo falta migración.
- El programa de ayeT corre **aislado**. `/anuncio.html` tiene la sesión, la interfaz y una CSP tan cerrada como la del resto. Al tocar «Ver el anuncio» abre `/anuncio-marco.html` en un iframe con `sandbox` sin `allow-same-origin` (también en su cabecera, por si alguien la abre sola). Para el navegador ese marco es un sitio ajeno: no lee la página, ni las cookies, ni lo guardado, y no puede hacer pedidos como la persona. Su CSP (`AD_FRAME_CSP` en `lib/gate.mjs`, repetida en `vercel.json`) es la única abierta a otros sitios.
- Los dos se hablan con `postMessage` (`v2/js/anuncio.js` y `v2/js/anuncio-marco.js`): cada lado revisa quién le escribe, y lo que diga el marco solo cambia el texto que se ve.

## Lo que falta probar

Nada de esto se ha probado con el programa real de ayeT: no hay cuenta. Con uno de mentira funciona de principio a fin. Al tener la cuenta, y antes de prenderlo para todos:

1. Ver un anuncio completo en Android, iPhone y computador, y revisar la consola: dentro del marco, tocar `localStorage`, `sessionStorage` o las cookies da error. Leído en su programa el 27 de diciembre de 2026: `sessionStorage` lo usa siempre con respaldo, pero la ventana de permisos (la que pregunta por las cookies) lee `document.cookie` sin respaldo y puede no salir. Preguntarles cómo se maneja el permiso dentro de un marco aislado.
2. Confirmar que llegue el aviso firmado y que las gemas sumen.
3. Si su programa no funciona aislado, la salida es servir `/anuncio-marco.html` desde **otro dominio** (no un subdominio con las mismas cookies) y agregarlo a `frame-src`. Nunca agregar `allow-same-origin` ni volver a cargar su programa en `/anuncio.html`: ahí podría hacer pedidos como la persona.
