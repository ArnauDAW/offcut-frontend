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
| `pages/home` | Portada: hero, servicios, últimos cortes, contacto |
| `pages/login`, `registro`, `activar-cuenta` | Comparten `auth-shared.css` |
| `pages/citas` | Reserva de citas |
| `pages/panel-cliente` | `/panel` |
| `pages/panel-admin` | `/admin`, con `admin-finanzas`, `admin-galeria` y `admin-shared.css` |
| `shared/components` | `header`, `footer`, `telegram-code`, `app-prompts` |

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
- Tipografías: `--font-display` (Fraunces), `--font-body` (Manrope), `--font-brand` y `--font-brand-alt`.
- Evita `overflow: hidden` en contenedores con hijos `sticky`; usa `overflow: clip`.
- Las variables `--admin-*` se definen en `:host`, para que también lleguen a los modales.

**Prettier**: `printWidth` 100 y comillas simples.

## Marca

- Fuentes pedidas por el cliente: **Kunstler Script** para «Offcut» y **Billa Mount** para «Barbería». Las dos requieren licencia comercial o web, y aún no tenemos los archivos.
- Mientras tanto, `--font-brand` usa *Monsieur La Doulaise* y `--font-brand-alt` usa *Pinyon Script*, de Google Fonts. Solo se aplican al logo del header y a los rótulos «Barbería Offcut» de la portada y de login/registro/activación.
- Para cambiarlas: añade los `.woff2` en `public/fonts`, su `@font-face`, y ponlas delante en esas dos variables.
- El rótulo de login/registro son los pseudo-elementos `::before` (foto y «Barbería») y `::after` («Offcut») de `auth-shared.css`, y solo se ve desde 1000 px de ancho.
- El logo original es `public/images/offcut-logo.png`. Los iconos de `public/icons` y `favicon.ico` se generaron a partir de él.

## PWA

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

## Pendiente

- Datos reales en `salon-info.ts`: dirección, teléfono, redes y titular legal. Hoy se muestran textos de ejemplo («Dirección del salón, Ciudad»).
- Sección «Mi cuenta» en el panel de admin. Ahora los datos del admin se cambian por SQL en el servidor.
- Botón «Reactivar» en los servicios desactivados (también necesita un endpoint en el backend).
- Fuentes reales del cliente cuando haya licencia.
- Favicon más legible: el logo en cursiva se distingue poco a 16–32 px.
