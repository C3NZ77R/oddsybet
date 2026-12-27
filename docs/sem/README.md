# Anuncios de Google: plan listo, en pausa

`google-ads.csv` se importa en Google Ads Editor (Cuenta → Importar → Desde archivo). Trae tres campañas de búsqueda para
Colombia, en español y todas **en pausa**: no gastan nada hasta que alguien las active.

| Campaña | Para qué | Cuándo prenderla |
|---|---|---|
| Marca | Salir de primeros cuando buscan oddsybet, oddsy bet u oddsy | Primero, mientras Google aprende la página |
| Predicciones | Pronósticos de hoy, fútbol, NBA, tenis y Champions | Después, con lo que sobre |
| Aprender | Qué es una cuota, cuándo vale la pena una apuesta | De última: trae gente que apenas empieza |

## Antes de gastar un peso

1. **Google puede rechazar la cuenta.** Su política de juegos de azar incluye a los sitios que comparan o promueven casas de
   apuestas, y en Colombia pide un operador autorizado por Coljuegos. Oddsybet no recibe apuestas ni enlaza casas con
   comisión, así que podría quedar por fuera, pero eso lo decide Google. Pídele la revisión con la campaña Marca y poca plata.
   Política: https://support.google.com/adspolicy/answer/15132179
2. **No pongas enlaces de afiliado** a casas de apuestas mientras haya anuncios: ahí sí haría falta la certificación.
3. **No digas en un anuncio** «seguro», «fija» ni «gana dinero». Tampoco uses el nombre de una casa de apuestas en el texto.
4. En edades, excluye «Desconocida» para no mostrarle anuncios a menores.
5. Pon un tope diario que no te duela perder y un costo máximo por clic.

## Cómo saber si sirve

Las visitas llegan marcadas con `utm_campaign` (marca, predicciones, aprender). El sitio no carga el código de seguimiento
de Google: la política de seguridad solo deja correr código propio, así que la puja es por clics y no por conversiones.
Mira a las dos semanas qué palabras trajeron gente que creó cuenta y apaga el resto.

Si cambia el dominio, reemplaza `oddsybet.vercel.app` en el CSV antes de importarlo.
