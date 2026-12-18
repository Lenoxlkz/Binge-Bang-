# Control de Versiones y Compatibilidad — BingeBang Kino

Este documento resume la estrategia de versionado semántico (`MAJOR.MINOR.PATCH`), la compatibilidad de `apiVersion` y los comandos repetibles de verificación antes de publicar una actualización.

## 1. Compatibilidad de `apiVersion`

| Bloque | `apiVersion` | Versión mínima de Kino | Qué habilita | Comportamiento en versiones anteriores |
| :--- | :---: | :--- | :--- | :--- |
| Base del manifiesto | `9` | **Kino 0.9.55+** | `home`, `search`, `browse`, `episodes`, `resolve`, `download`, `scopedSearch`, `categories`, `section`, `fetchHosts: "any"`, `streamHosts: "any"`, textos ES/EN | N/A (versión base mínima requerida) |
| Pantalla interactiva | `enhancements["14"]` | **Kino 0.9.74+** | `screen()` y `screenEvent()`, `AppBar` fusionado, `NavigationBar`, filtros por plataforma/género, ruta `detail` | Se instala como plugin estándar de catálogo sin bloque de pantalla |
| Navegador visual y Social | `enhancements["20"]` | **Kino 0.9.81+** (share cards **0.9.84+**) | `kino.visualBrowser.open` (`verifyAccess`), `consumes.social` (`wall.share`), `openFrom.routes: ["detail"]` | La verificación usa la cookie manual en Ajustes; las funciones de pantalla anteriores siguen operativas |

## 2. Reglas para incrementar la versión (`kino-plugin.json`)

1. **`PATCH` (`1.0.x`)**: Correcciones de selectores/endpoints de BingeBang, ajustes de subtítulos, cambios de estilo o corrección de textos sin romper contratos de `ref` o rutas.
2. **`MINOR` (`1.x.0`)**: Nuevas filas de catálogo, nuevos filtros o mejoras retrocompatibles en la pantalla o nuevos servidores de respaldo.
3. **`MAJOR` (`x.0.0`)**: Cambios incompatibles en formatos de `ref`, eliminación de ajustes guardados o subida del `apiVersion` base.
4. Siempre actualizar `kino-plugin.json`, `CHANGELOG.md` y reconstruir `plugin.js` (`npm run build`) en la misma entrega.

## 3. Lista de verificación antes de publicar cualquier cambio

```bash
# 1. Recompilar y comprobar determinismo del bundle
npm run build
npm run check:built

# 2. Validar contrato, permisos, QuickJS y cobertura bilingüe (sin errores ✓ y revisar !)
node sdk/validate.mjs .

# 3. Pruebas automatizadas offline (sin red) + replay de fixtures
npm test

# 4. Verificación en vivo de catálogo y pantallas (celular y TV)
node sdk/run.mjs . home
node sdk/run.mjs . search "inception"
node sdk/run.mjs . screen
node sdk/run.mjs --device tv . screen
node sdk/run.mjs --lang en . screen
```

## 4. Registro de versiones publicadas

| Versión | Fecha | Estado | Notas clave |
| :--- | :--- | :--- | :--- |
| `1.0.8` | 2026-12-17 | Corrección | Ventana única de verificación en Ajustes con banner + botón «Ir a Ajustes» en Explorar/Detalle y guía de 8 pasos; eliminación de ventana duplicada al reproducir; `visualBrowser` en WebView nativo (`; wv`) para consistencia real de `cf_clearance` con `browser.capture`, recuperación Pass 2 ante ruido `cdn-cgi` y contrato real en `validateSettings` |
| `1.0.7` | 2026-12-17 | Corrección | Captura ampliada (`/api/player/env`, `gate`, `resolve`, `cdn-cgi`, `bingeapi.st`) con reintento limpio sin conflicto Chrome/WebView UA cuando el pase 1 devuelve `0` peticiones, priorización multicandidato (`.m3u8` sobre `.txt` cifrados), extracción extendida de `X-BB-Ticket`/`atob()` y aislamiento de `Referer`/`User-Agent` en BingeAPI |
| `1.0.6` | 2026-12-17 | Corrección | Captura autenticada en WebView de `x-bb-ticket` y cookies cuando `/api/player/sources` devuelve `403` sin ticket inline (incluyendo cambio de servidor `srv|`); exclusión de `workers.dev/*.txt` del `match` primario para evitar cierre prematuro de `captureAll` sobre flujos cifrados `"~'8..."` |
| `1.0.5` | 2026-12-17 | Corrección | Validación real `#EXTM3U`/`<MPD>` de flujos en `resolve()` (evita HTML/segmentos `.ts` en ExoPlayer) + consulta a `/api/player/sources` sin `bb-ticket` inline; filtro de géneros en Catálogo y Explorar con `genres=` y mapeo Cine/Serie; persistencia real de `page`/`hasMore` para «Cargar más» |
| `1.0.4` | 2026-12-16 | Corrección | Listas de pantalla movidas a `kino.storage` JSON (`state` < 1 KB, sin bloqueo de pestañas tras «Cargar más»), corrección de `"[object Object]"` + `.remove()` en almacenamiento, soporte HLS `.txt` (`workers.dev`), petición base `/api/player/sources` y eliminación de cuelgue de 20 s en `resolve()` |
| `1.0.3` | 2026-12-16 | Corrección | Firma real de `kino.browser.capture(url, options)` y lectura de `cap.media[0]` para evitar `invalid_request: the address must be http or https` en `resolve()` |
| `1.0.2` | 2026-12-16 | Corrección | Aislamiento de jar de cookies (`cookies: false`) + `Sec-CH-UA` + captura de iframe en `resolve()` y fallback HTML de ventana visual; tolerancia «No hay más que mostrar» con botón deshabilitado (`enabled: false`) en Calendario y Catálogo |
| `1.0.1` | 2026-12-16 | Corrección | Botón «Listo» y cookies multi-clave + User-Agent en ventana visual, paginación real «Cargar más» en Catálogo/Calendario/Home, diálogo de verificación previo a la URL exacta del video e imágenes del calendario |
| `1.0.0` | 2026-12-15 | Inicial | Catálogo completo BingeBang, filtros por plataforma/género, episodios, subtítulos ES, pantalla unificada Móvil/TV, verificación visual y borrador Kino Social |
