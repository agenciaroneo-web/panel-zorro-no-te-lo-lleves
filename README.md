# Panel de festejos · Zorro, No Te Lo Llevés!

CRM simple + métricas + avisos a Meta. Una tarjeta por cada persona que consulta; cuando el equipo toca **✓ Reservó**, Meta recibe un `Purchase` con el valor del festejo y aprende a buscar más familias como esa.

| Pieza | Dónde está |
|---|---|
| **Pantalla del panel** (`index.html`) | GitHub Pages (a publicar). Con `?demo=1` se ve con datos inventados |
| **Base de consultas** | Una Google Sheet, con las hojas `Consultas` y `Embudo` |
| **Servidor** | El Apps Script de esa planilla (`apps-script/Codigo.gs`), publicado como aplicación web |
| **Landing** | `festejos.zorronotelolleves.com` → manda cada consulta y cada paso de la calculadora a la planilla |

La landing y el panel le hablan a la URL `/exec` de la aplicación web:
- En la landing (`zorro-landing/index.html`) va en `MEDICION.API`.
- En el panel (`index.html`) va en `API_URL`.

Esa URL no es secreta. Lo secreto queda en las **Propiedades del script**, nunca en GitHub:

| Propiedad | Qué es |
|---|---|
| `CLAVES` | La clave del panel. La genera `configurarClaves()` |
| `META_PIXEL_ID` | `1172175512297614` ("Zorro · Landing festejos"). Es el mismo que va en `MEDICION.PIXEL_ID`. Lo carga `configurarClaves()` |
| `META_TOKEN` | Token de la API de Conversiones de ese píxel. Sin él, Meta no recibe las reservas |
| `META_AD_ACCOUNT` | `41360634`. Lo carga `configurarClaves()` |
| `META_CAMPANAS` | Opcional. Números de campaña separados por coma. Sin él, el panel muestra solo la de la landing |
| `META_ADS_TOKEN` | Token con permiso `ads_read` sobre la cuenta, para traer gasto, frecuencia, resultados y presupuesto. Sin él, el panel no muestra los anuncios |
| `META_TEST_EVENT_CODE` | Solo para probar en "Probar eventos". Después hay que borrarlo |

## Instalar (una vez)

1. Crear una Google Sheet nueva: **"Panel · Zorro, No Te Lo Llevés!"**.
2. Ir a Extensiones → Apps Script, pegar `apps-script/Codigo.gs` y guardar.
3. Elegir la función `configurarClaves` y tocar **Ejecutar**. La primera vez hay que autorizar con la cuenta de Google.
4. Copiar la clave que aparece en el registro de ejecución.
5. Ir a **Implementar → Nueva implementación**, tipo **Aplicación web**, con estas opciones:
   - Ejecutar como: **Yo**.
   - Quién tiene acceso: **Cualquier persona**.
6. Copiar la URL que termina en `/exec` y cargarla en la landing y en el panel.
7. Cargar las propiedades de Meta: píxel, token y token de anuncios.
8. Si se cambia el código: **Implementar → Administrar implementaciones → Editar → Versión nueva**. Así la URL no cambia.

## Etapas del tablero y eventos a Meta

| Columna | Qué significa | Evento a Meta |
|---|---|---|
| 🆕 Nuevas | Completó la calculadora (o se cargó a mano) | `Lead` (lo manda la landing, solo si no es "recién averiguo") |
| 💬 Hablando | Ya le escribimos o respondió | `Contactado` |
| ↻ Recontactar | Hay que volver a escribirle tal día (aparece en "Para hoy") | — |
| 🎉 Reservó | Pagó la seña. Se carga el valor total del festejo | `Purchase` en ARS con ese valor |
| ✕ No reservó | Con el motivo: precio, fecha ocupada, otro salón… | — |

- Las consultas cargadas a mano (las que entran directo por WhatsApp) solo mandan la reserva: Meta la cruza por el teléfono.
- Cada evento se manda **una sola vez** por tarjeta. La tarjeta muestra "✓ Meta: Purchase" o un aviso si falló.
- El `Lead` usa el mismo `event_id` que el píxel del navegador: Meta lo cuenta una sola vez.

## Para que "Qué anuncio vende" cruce bien

En cada anuncio que va a la landing, cargar en **Parámetros de URL**:

```
utm_source=facebook&utm_medium=paid&utm_campaign={{campaign.name}}&utm_adset={{adset.name}}&utm_ad={{ad.name}}
```

Así cada consulta y cada reserva quedan atadas al nombre exacto del anuncio en Meta.

## Métricas

| Métrica | Cómo se calcula |
|---|---|
| Costo por mensaje | Gasto de los anuncios que generan conversaciones ÷ conversaciones de WhatsApp |
| Costo por clic | Gasto de los anuncios a la web ÷ clics en el enlace |
| Costo por consulta | Gasto de los anuncios a la web ÷ calculadoras completas que vinieron de anuncios |
| Costo por reserva | Todo el gasto ÷ reservas del período, incluidas las cargadas a mano |
| Facturación y retorno | Suma del valor de los festejos reservados ÷ gasto |

Los semáforos comparan contra `OBJ`, arriba del script del panel: mensaje $2.000, clic $400, consulta $6.000 y reserva $120.000. Ajustarlos cuando haya historia.
