# OFFCUT: frontend

Web de OFFCUT, una barbería: portada pública, reservas, panel de cliente y panel de administración. También se instala como PWA.
El backend Spring Boot está en otro repositorio: `ArnauDAW/offcut-backend`, con su propio `CLAUDE.md`. El despliegue se describe allí, en `deploy/DESPLIEGUE.md`.

## Cómo trabajar en este proyecto

- Responde en español. Los textos de la web y los comentarios del código también van en español.
- Pregunta antes de hacer commit o push. La rama de trabajo es `main`.
- El negocio es solo barbería. La tienda está oculta (`shopEnabled: false`).
- No cambies la lógica de login y registro salvo que haga falta.

## Stack

Angular 22 **zoneless** con componentes standalone · TypeScript · CSS propio con variables · `intl-tel-input` · `@angular/service-worker`.

`@angular/service-worker` está fijado a la misma versión que `@angular/core` (22.2.1). Si actualizas Angular, actualiza los dos a la vez.

## Comandos

```bash
npm start                # ng serve en http://localhost:4200, con proxy de /api a localhost:8080
npm run start:prod       # ng serve con la configuración de producción
npm run build            # dist/offcut-frontend/browser
npm test
```

Mide Lighthouse sobre un build de producción: en modo desarrollo la puntuación sale mucho más baja.

## Estructura (`src/app`)

| Ruta | Contenido |
|---|---|
| `core/config/salon-info.ts` | Datos públicos del salón: dirección, horario, redes y datos legales |
| `core/services` | `auth`, `salon-service` (`SalonServiceApi`), `pwa-install`, interceptor JWT |
| `core/guards` | `auth`, `admin`, `client-panel` |
| `core/utils/refresh-view.ts` | Operador para repintar tras una respuesta HTTP |
| `core/utils/error-reporter.ts` | `ErrorHandler` que, en producción, envía los errores de la web a `/api/client-errors` (máx. 5 por visita) |
| `core/services/public-hours.ts` | Horario público desde `/api/schedule/week` (portada, contacto y pie); si falla, usa el de `salon-info.ts` |
| `pages/home` | Portada: hero, servicios, últimos cortes, contacto |
| `pages/login`, `registro`, `activar-cuenta` | Comparten `auth-shared.css` |
| `pages/citas` | Reserva de citas |
| `pages/panel-cliente` | `/panel` |
| `pages/panel-admin` | `/admin`, con `admin-finanzas`, `admin-galeria` y `admin-horario`, que se descargan al abrirlos (`@defer`) |
| `shared/panel` | Piezas comunes de los dos paneles: `panel-ui.css`, `app-icon`, `appModal` y `Dialogs` |
| `shared/components` | `header`, `footer`, `telegram-code`, `app-prompts` (aviso de instalar y de nueva versión), `install-guide` (ventana con los pasos para instalar en iPhone y Android), `reschedule-dialog` (cambiar la hora de una cita; la usan el panel del cliente y el calendario del admin) |

Solo la portada va en el bundle inicial; el resto de páginas se cargan bajo demanda.

## Convenciones

**Zoneless**
- Asignar un campo dentro de un `subscribe` no repinta la vista. Usa `.pipe(refreshView(this.cdr))` o signals.
- Los componentes que viven fuera del `router-outlet` (header, footer) llaman a `markForCheck` en `NavigationEnd`.
- `ng.getComponent` solo existe en modo desarrollo.

**API**
- Las URL son relativas (`API_BASE_URL = ''`): en local las reenvía `proxy.conf.json` y en producción Caddy.
- No añadas `http://localhost:8080` en el código.

**Rendimiento del panel de admin**
- Usa la caché `memo(key, deps, compute)` y crea los formateadores una sola vez, como constantes `FMT_*` a nivel de módulo.
- Con cientos de citas, calcular en cada repintado se nota mucho.
- Los recursos pesados se cargan bajo demanda; por ejemplo, Google Maps solo tras pulsar «Mostrar mapa».
- Las animaciones del hero solo usan `transform`: animar la opacidad retrasa el LCP.

**Estilos**
- Usa las variables de `src/styles.css`: `--ink`, `--cream`, `--paper`, `--gold`, `--gold-soft`, `--radius*`, `--shadow-*`, `--ease`.
- Tipografías: `--font-display` (Fraunces), `--font-body` (Manrope) y `--font-brand-alt`.
- Evita `overflow: hidden` en contenedores con hijos `sticky`; usa `overflow: clip`.

**Idioma**: `LOCALE_ID` es `es` (`app.config.ts`), así que `DatePipe` y `DecimalPipe` formatean en español («miércoles», «14,50»).

## Traducción al catalán (`core/i18n`)

- La web pública está en castellano y catalán. El selector ES / CA está en la cabecera y en el menú del móvil; la elección se guarda en `localStorage` (`offcut_lang`). Si no hay elección, se usa el idioma del navegador.
- **El texto en castellano es la clave**: `{{ 'Reserva tu cita' | t }}`, con variables `{{ 'Hola, {name}' | t: { name: userName } }}`, y en el código `i18n.t('...')`. Lo que no esté en `core/i18n/ca.ts` sale en castellano.
- Al añadir o cambiar un texto público, pon `| t` y su traducción en `ca.ts` con la clave idéntica (también espacios y signos).
- Fechas: `| ldate` en vez de `| date`, e `i18n.intlLocale()` en vez de `'es-ES'`. En catalán el mes ya lleva «de» (`ldate` lo corrige solo).
- Los mensajes de error se traducen al pintarlos (`{{ errorMessage | t }}`), así que también los del servidor que estén en `ca.ts`. Los nombres de servicios también pasan por `| t`.
- `ca.ts` es un trozo aparte (~13 KB) que solo se descarga al elegir catalán.
- En `ng serve`, `window.__i18nMissing` (consola del navegador) lista los textos mostrados en catalán sin traducción.
- El panel de administración no se traduce. Los mensajes de Telegram tampoco (salen del backend).

**CI**: `.github/workflows/ci.yml` hace `npm ci` y el build de producción en cada push a `main`.

**Prettier**: `printWidth` 100 y comillas simples.

## Marca

- Fuentes pedidas por el cliente: **Kunstler Script** para «Offcut» y **Billa Mount** para «Barbería». Las dos requieren licencia comercial o web, y aún no tenemos los archivos.
- «Offcut» no usa fuente: es el **logo de Arturo** en todas partes (cabecera, pie, paneles, login y registro), con la clase `.brand-logo` (`styles.css`). El dibujo `public/images/offcut-logo-mask.webp` hace de máscara y toma el color del texto; el tamaño se cambia con `--logo-h`.
- Para «Barbería», mientras tanto, `--font-brand-alt` usa *Pinyon Script*, de Google Fonts.
- En el hero de la portada, «Offcut» es el **logo original** de Arturo: `public/images/offcut-logo-hero.png` (blanco sobre transparente). El cartel escala con el ancho y con la altura (`--logo-w`), para que no se corte en móviles en horizontal.
- Color principal: **gris marengo** (`--ink: #2f3136`), antes azul tinta.
- Para cambiarlas: añade los `.woff2` en `public/fonts`, su `@font-face`, y ponla delante en `--font-brand-alt`.
- El rótulo de login/registro son los pseudo-elementos `::before` (foto y «Barbería») y `::after` («Offcut») de `auth-shared.css`, y solo se ve desde 1000 px de ancho.
- El logo original es `public/images/offcut-logo.png`. Los iconos de `public/icons` y `favicon.ico` se generaron a partir de él.

## PWA

- Instalada, la app bloquea el zoom (`lockAppZoom` en `PwaInstall`: meta viewport y `gesturestart`) y quita el rebote del scroll (clase `.app-standalone`). En el móvil los campos tienen 16 px o más para que iPhone no haga zoom al escribir.
- Configuración: `ngsw-config.json` y `public/manifest.webmanifest` (nombre «Offcut»).
- El service worker solo funciona en producción: `ng serve` en modo desarrollo no lo usa.
- `/api` nunca se cachea.
- `PwaInstall` guarda el evento `beforeinstallprompt`. Lo usan `AppPrompts` (aviso flotante de instalar y de nueva versión) y el bloque «App Offcut» de Contacto.
- En iPhone no hay botón de instalar: se muestran instrucciones de Safari.
- El navegador integrado de Claude Desktop no admite service workers. Para probar la PWA usa Chrome.
- Falta probarla en un móvil real.

## Producción

- Web: https://34-175-194-249.sslip.io
- `Dockerfile` compila Angular y lo sirve con Caddy.
- `Caddyfile` gestiona HTTPS, reenvía `/api` a `backend:8080`, hace el fallback de rutas a `index.html` y define la caché (un año para ficheros con hash, `no-cache` para la página y el service worker).

## Diseño de la web pública

- Mismo lenguaje que los paneles: neutros limpios (`--cream`, `--paper`, `--sand`), superficies planas con borde fino, botones de 12 px de radio, títulos en Manrope (`.section-title`). Nada de degradados, sombras grandes, rótulos en mayúsculas ni números decorativos.
- Cabecera blanca con el menú a la vista en el ordenador; sobre la foto de portada es transparente y sin logo, porque el cartel ya lo es. En el móvil, hamburguesa.
- El horario sale en Contacto y en el pie; el estado (abierto o cerrado), en el hero.
- El login y el registro, los títulos de los textos legales y los pies de foto de la galería aún usan Fraunces.

## Diseño de los paneles

- Los paneles no usan la cabecera ni el pie de la web (`app.html`, `isPanelPage`): tienen su menú lateral o superior, y en el móvil (hasta 860 px) una barra de pestañas abajo.
- `shared/panel/panel-ui.css` es el sistema de diseño. Los dos paneles lo cargan con `ViewEncapsulation.None` y **todo cuelga de `.pui`**: botones (`.btn`), tarjetas (`.card`), indicadores (`.stats`), estados (`.chip[data-status]`), formularios (`.field`, `.form-grid`), listas (`.rows`), ventanas (`.modal`). Los módulos hijos lo heredan; no repitas estos estilos en sus CSS.
- Solo Manrope, sin serifas ni textos por debajo de 12 px (salvo los ejes de los gráficos); el dorado es el acento.
- Iconos: `<app-icon name="calendar" />` (trazos en `icon.ts`), no emojis ni símbolos.
- Ventanas: `<dialog appModal (dismissed)="...">`. Para preguntar, `Dialogs.confirm()` y `Dialogs.prompt()` en lugar de los del navegador.
- La sección va en la URL (`/admin?s=citas`, `/panel?s=historial`).
- Los huecos de «Nueva cita» y las franjas del calendario salen del horario del servidor: no escribas horas a mano.

## Panel de admin

- Clientes: editar nombre (lo fija), bloquear o desbloquear, eliminar, filtro de bloqueados y aviso de no presentados. Al tercer no presentado propone bloquear.
- Calendario: el detalle de la cita es una ventana con completar, no presentado, cambiar hora y cancelar.
- Finanzas: gastos fijos mensuales; clientes nuevos y recurrentes, porcentaje de no presentados y demanda por día y hora; exportación trimestral para la gestoría (CSV con base imponible e IVA del 21 % y los gastos).
- Horario: horario semanal, días cerrados y horas bloqueadas. La reserva y el cambio de hora calculan los huecos con `freeStartTimes` (en `salon-service.ts`) a partir de `/api/schedule/day`; ya no hay horas escritas a mano.
- Servicios: reactivar. «Mi cuenta»: nombre, correo y contraseña del admin.
- Faltas: la ficha muestra si paga por adelantado y deja quitar la penalización. En el detalle de una cita cerrada: «En realidad no vino» (completada → falta) y «Sí vino: quitar la falta». Las citas pagadas por la web muestran el pago, las devoluciones y, si falló, «Reintentar».

## Panel del cliente y reservas

- La reserva (`pages/citas`) es una sola pantalla: servicio, barba, tira de días y horas por turnos, con el resumen siempre a la vista (columna en escritorio, barra abajo en el móvil). Usa `panel-ui.css`, como los paneles. Al entrar elige el primer servicio y el primer día con hueco; `?servicio=ID` preselecciona un servicio.
- Tarjeta de fidelización (sellos) y lista de espera. Si un día está completo, la reserva ofrece apuntarse a la lista de espera.
- El descuento de fidelización se muestra en la confirmación de la reserva.
- **Faltas y pago por adelantado**: `GET /api/penalty/me`. Con dos faltas sin avisar, la reserva suma el recargo y el botón es «Pagar y reservar»: el backend devuelve la cita `PENDING` con `checkoutUrl` y la web va a Stripe. Al volver (`/citas?pago=ok|cancelado&cita=ID`), `handlePaymentReturn` espera la confirmación o libera el hueco. El panel avisa de las faltas y deja pagar una reserva pendiente. Condiciones en el aviso legal (`#reservas`).

## Sesión

- `Auth.refreshSession()` se llama al arrancar (`app.ts`) y renueva el token de 90 días.
- El interceptor cierra la sesión ante un 401 de la API, o un 403 de cuenta bloqueada, y lleva al login, que explica el motivo (`sessionEndReason`). El 401 de `/api/auth/login` es «contraseña incorrecta» y no cierra nada.

## Pendiente

- Tres tests de Angular (`app`, `home` y `activar-cuenta`) fallan al crear el componente: en el entorno de pruebas faltan `window.matchMedia` y algún proveedor. El CI solo hace el build.
- Que alguien nativo revise las traducciones al catalán de `core/i18n/ca.ts`, sobre todo los textos legales.
- TikTok y Facebook no salen en el pie hasta que tengan URL en `salon-info.ts`.
- Probar en un móvil real la guía de instalación, el bloqueo de zoom de la PWA y el hero en horizontal.
- Fuentes reales del cliente cuando haya licencia.
- Favicon más legible: el logo en cursiva se distingue poco a 16–32 px.
