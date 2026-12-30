# EcoPulse · escenario de Make

Sol Brenda Salas, Lic. en Ciencia de Datos. Esta carpeta suma una automatización real con [Make](https://www.make.com) al proyecto EcoPulse: reportes ciudadanos de eventos ambientales en el NOA, con foto, GPS, verificación y exportación GeoJSON/CSV, sobre Solana Devnet.

El costo objetivo es **USD 0**. El escenario usa solo el plan gratis de Make, Google Sheets y un bot de Telegram.

## Qué hace

Cuando la app crea un reporte ciudadano, o cuando una confirmación deja ese reporte en estado `verified`, el servidor envía un JSON a un Custom webhook de Make. El escenario:

1. Recibe el webhook al instante.
2. Descarta cualquier payload que no sea un reporte ciudadano con `report_id`.
3. Normaliza el registro en columnas fijas y lo agrega a Google Sheets.
4. Si `notify` es verdadero, manda un aviso por Telegram.

La app ya manda los campos normalizados: etiquetas en español, coordenadas redondeadas a 2 decimales (igual que el listado público) y textos que empiezan con `=`, `+`, `-` o `@` prefijados para que Sheets no los interprete como fórmula. No se envían la wallet, la foto ni la URL de la imagen.

`notify` queda en verdadero cuando:

- el reporte se crea con severidad alta o crítica;
- el reporte se crea como incendio o inundación con severidad media o mayor;
- una confirmación deja verificado un reporte de severidad media o mayor que todavía no había disparado el aviso al crearse, y es la primera confirmación.

El envío está **apagado por defecto**. Solo ocurre si `MAKE_WEBHOOK_URL` apunta a un webhook HTTPS de Make.

```mermaid
flowchart LR
  A[App EcoPulse] -->|POST JSON si MAKE_WEBHOOK_URL está definido| B[Make · Custom webhook]
  B --> C{source = citizen y hay report_id?}
  C -->|sí| D[Google Sheets · hoja Reportes]
  D --> E{notify = true?}
  E -->|sí| F[Telegram · aviso]
  E -->|no| G[Fin]
  C -->|no| G
```

## Por qué este diseño

El plan gratis, verificado el 30 de diciembre de 2026 en la [página oficial de precios](https://www.make.com/en/pricing) y en la [API pública de planes](https://www.make.com/api/cashier/public/products?countryCode=US&isUsPlanExperiment=true&type=PLAN), incluye:

- **1.000 créditos por mes**. Make ahora llama créditos a lo que antes llamaba operaciones. En apps que no son de IA, 1 operación = 1 crédito.
- **Intervalo mínimo de 15 minutos** entre corridas programadas.
- **2 escenarios activos**.
- **5 minutos** como máximo por ejecución.
- **512 MB** de transferencia de datos.

Un webhook instantáneo es el diseño más simple dentro de ese plan:

- No choca con el intervalo de 15 minutos, porque el escenario corre cuando llega el reporte.
- No gasta créditos en consultas vacías. Un sondeo cada 15 minutos serían 2.880 corridas al mes; aunque el trigger no cobre cuando no hay datos nuevos, el módulo HTTP sí cobraría en cada lectura.
- Cada reporte nuevo consume pocos créditos: 1 el webhook, 1 la fila de Sheets y 1 Telegram solo si hay aviso.

La lectura programada de `GET /api/reports` queda como alternativa si algún día no se puede exponer el webhook. Hoy no hace falta.

## Qué se validó del blueprint

El archivo [`ecopulse-reportes.blueprint.json`](ecopulse-reportes.blueprint.json) sigue la forma `{ name, flow, metadata }` que Make usa al exportar un escenario y que documenta la [API de blueprints](https://developers.make.com/api-documentation/api-reference/scenarios/blueprints). Los identificadores de módulo salen de exportaciones públicas y de la documentación de Make: `gateway:CustomWebHook` v1, `google-sheets:addRow` v2 y `telegram:SendReplyMessage` v1.

**No se importó en una cuenta real de Make.** Esta máquina no tiene la cuenta de Sol. Después de importar, Make puede pedir recrear el webhook, elegir las conexiones y, si una versión de módulo cambió, volver a seleccionar el módulo. El script `npm run make:validate` comprueba JSON, forma, módulos esperados y ausencia de secretos. No comprueba que el diseñador de Make acepte cada campo.

El blueprint no incluye URL de webhook, token de Telegram, API key ni ID de planilla. El chat de Telegram queda como `YOUR_TELEGRAM_CHAT_ID`.

## Importar el blueprint

1. Entrá a [Make](https://www.make.com) con Google y quedate en el plan Free.
2. Creá un escenario nuevo: **Scenarios → Create a new scenario**.
3. En el escenario vacío, abrí el menú de tres puntos arriba a la derecha → **Import blueprint**.
4. Elegí `automatizacion/make/ecopulse-reportes.blueprint.json` y guardá. El archivo pesa mucho menos de 2 MB, el máximo que documenta Make para importar.
5. Abrí el primer módulo, **Webhooks → Custom webhook**, y creá un webhook nuevo. Copiá la URL. Esa URL es un secreto: no la subas al repo.
6. Opcional y recomendado: en el webhook, agregá una API key. Make la exige en el header `x-make-apikey`. El mismo valor va en `MAKE_WEBHOOK_API_KEY`.
7. Con el escenario en **Run once**, o con el webhook en escucha, enviá el payload de ejemplo para que Make detecte los campos:

```bash
MAKE_WEBHOOK_URL='https://hook.eu1.make.com/REEMPLAZAR' npm run make:simulate
```

Usá el host que te haya dado Make (`eu1`, `eu2`, `us1`, `us2` o `hook.make.com`).

8. Completá Google Sheets y Telegram como se indica abajo.
9. Guardá el escenario y activalo. En Free puede haber como máximo 2 escenarios activos.
10. En el hosting de la app, cargá `MAKE_WEBHOOK_URL` y, si la configuraste, `MAKE_WEBHOOK_API_KEY`. Volvé a desplegar. En local, copiá `.env.example` a `.env.local`.

Si Make no reconoce un módulo por cambio de versión, borralo y agregá de nuevo **Google Sheets → Add a Row** o **Telegram Bot → Send a Text Message or a Reply**, y volvé a mapear los campos `{{1.*}}`.

## Conectar Google Sheets

1. Entrá a Google Sheets con la misma cuenta de Google, o con otra, y creá una planilla llamada `EcoPulse reportes`.
2. Renombrá la primera hoja a `Reportes`.
3. Pegá esta fila de encabezados, en este orden:

```
recibido_en,evento,reporte_id,categoria,categoria_etiqueta,severidad,severidad_etiqueta,estado,titulo,descripcion,ubicacion,lat,lng,confianza,confirmaciones,sha256,creado_en,avisar
```

4. En Make, abrí el módulo **Google Sheets → Add a Row**.
5. Creá la conexión con **Sign in with Google** y aceptá los permisos de Sheets y Drive.
6. Elegí la planilla y la hoja `Reportes`. Dejá **Table contains headers** en Yes.
7. Confirmá que las columnas siguen mapeadas a `{{now}}`, `{{1.event}}`, `{{1.report_id}}` y el resto de los campos del webhook.

La planilla queda en tu Drive. No hace falta un proyecto de Google Cloud propio: Make usa su conexión estándar.

## Bot de Telegram y chat_id

1. En Telegram, abrí [@BotFather](https://t.me/BotFather).
2. Enviá `/newbot`, elegí un nombre visible y un usuario que termine en `bot`.
3. BotFather responde con el token. Guardalo fuera del repo. Quien tenga el token controla el bot.
4. Abrí el chat con tu bot y tocá **Start**, o enviá `/start`. Un bot no puede escribirte si nunca le hablaste.
5. Para un chat privado, el `chat_id` es tu ID numérico. La documentación de Make indica reenviar un mensaje a [@userinfobot](https://t.me/userinfobot) y copiar el User ID. También podés abrir `https://api.telegram.org/bot<TOKEN>/getUpdates` después del `/start` y leer `message.chat.id`. No pegues esa URL con el token en tickets, capturas ni en el repo.
6. En Make, abrí **Telegram Bot → Send a Text Message or a Reply**, creá la conexión con el token y reemplazá `YOUR_TELEGRAM_CHAT_ID` por ese número.
7. Si el aviso tiene que ir a un grupo, agregá el bot al grupo, mandá un mensaje y obtené el ID del chat. En grupos el ID suele ser negativo.

El token vive solo en la conexión de Make.

## Consumo estimado frente al plan gratis

Cuentas según la [ayuda oficial de créditos](https://help.make.com/how-features-use-credits): el webhook cobra 1 crédito cuando entrega datos, **Add a Row** cobra 1 crédito por fila y Telegram cobra 1 crédito por mensaje. Los filtros no cobran.

| Caso | Créditos |
| --- | --- |
| Reporte que solo se registra | 2 |
| Reporte que además avisa por Telegram | 3 |
| Confirmación verificada que solo se registra | 2 |
| Confirmación que dispara el aviso | 3 |
| `Run once` de prueba | igual que una corrida real |

Con 1.000 créditos al mes, un uso de portfolio entra holgado. Ejemplo: 150 reportes nuevos, 40 de ellos con aviso, y 30 confirmaciones verificadas sin aviso extra = `150×2 + 40×1 + 30×2 = 400` créditos. El techo práctico, si todos los eventos avisaran, ronda los 300 eventos mensuales.

Cada prueba manual también gasta créditos. Si se acaban los 1.000, Make detiene los escenarios hasta el mes siguiente. El plan Free no incluye compra automática de créditos extra.

El intervalo de 15 minutos no aplica a este escenario mientras el webhook esté en modo inmediato. Sí aplicaría si más adelante se programa una lectura periódica.

## Make y n8n en este caso

| | Make Free | n8n |
| --- | --- | --- |
| Costo para este flujo | USD 0 en el plan Free | n8n Cloud no tiene plan gratis permanente: hay una prueba de 14 días y después planes pagos. La Community Edition self-hosted es gratis. |
| Hosting | Make aloja el escenario | Cloud lo aloja n8n. Self-hosted lo alojás vos, con un servidor, actualizaciones y HTTPS para el webhook. |
| Límites | 1.000 créditos/mes, 2 escenarios activos, 15 minutos mínimo si el escenario es programado, 5 minutos por ejecución | Cloud cobra por ejecución completa del workflow, no por cada paso. Self-hosted Community no usa esa cuota de créditos, pero el límite pasa a ser tu máquina. |
| Facilidad | Entrar con Google, importar el blueprint y conectar Sheets y Telegram sin instalar nada | El editor es claro, y self-hosted pide más operación. Para aprender con costo cero y sin servidor, Make llega antes. n8n conviene si ya podés hostear y querés el flujo versionado junto al código. |

Fuentes de n8n consultadas el 30 de diciembre de 2026: [precios](https://n8n.io/pricing/) y [cómo elegir Cloud o self-hosted](https://docs.n8n.io/choose-how-to-use-n8n).

## Variables de la app

En [`.env.example`](../../.env.example):

- `MAKE_WEBHOOK_URL`: vacío por defecto. Solo se aceptan `https://hook.make.com/...` y `https://hook.eu1.make.com/...` (también `eu2`, `us1` y `us2`).
- `MAKE_WEBHOOK_API_KEY`: opcional. Si está, se envía en `x-make-apikey`.

Si Make no responde, la creación o la confirmación del reporte igual se completa. El fallo queda en el log del servidor, sin la URL.

## Pruebas locales

```bash
npm test
npm run make:validate
npm run make:simulate
```

`make:simulate` imprime el payload de ejemplo. Solo llama a Make si `MAKE_WEBHOOK_URL` está definido en el entorno.
