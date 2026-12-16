# BingeBang para Kino

Plugin de código abierto para **Kino** (Android y Android TV) que integra el catálogo de películas y series de **BingeBang**, filtros por plataforma y género, calendario de estrenos, subtítulos automáticos en español y reproducción multi-servidor con respaldo **BingeAPI**.

## Qué incluye

- **Inicio y Categorías**: Tendencias semanales, títulos populares, estrenos en 4K (priorizable desde Ajustes), colecciones por plataforma (`Netflix`, `Max / HBO`, `Disney+`, `Prime Video`, `Apple TV+`, `Crunchyroll`) y calendario de próximos episodios.
- **Pantalla propia (Móvil y Android TV)**:
  - **Explorar**: Tarjeta destacada (*hero*), buscador integrado y rieles de estrenos 4K, películas y series.
  - **Catálogo**: Filtros combinables por tipo, plataforma, orden y selector de género en hoja inferior buscable.
  - **Calendario**: Próximos capítulos ordenados por fecha (`America/Bogota`).
  - **Ajustes**: Estado de sesión, verificación visual con `visualBrowser`, selector de servidor preferido (`Yildun`, `Sirius`, `Nashira`, `BingeAPI`, etc.) y subtítulos automáticos.
- **Kino Social**: Botón **Compartir** que prepara un borrador en el muro de Kino Social (nunca publica sin tu confirmación).

## Instalación en Kino (Celular y TV)

1. Abre **Kino** y entra a **Plugins** -> **Agregar un plugin**.
2. Selecciona **Desde un repositorio de GitHub** y pega `usuario/repositorio` de este plugin (o la URL directa a `kino-plugin.json`).
3. Revisa la hoja de permisos y pulsa **Instalar**.
4. Si usas VPN o red corporativa y al reproducir aparece una verificación de acceso:
   - Entra a **Ajustes** del plugin BingeBang y pulsa **Verificar acceso en BingeBang** (o pega la cookie `bb_session` manualmente si estás en un dispositivo sin WebView).

## Estructura del proyecto

- `kino-plugin.json`: Manifiesto principal (`apiVersion: 9` + `enhancements` `14` y `20`).
- `src/`: Código fuente modular ES (`catalog.js`, `client.js`, `mappers.js`, `settings.js`, `share.js`, `screen.js`, `constants.js`, `plugin.js`).
- `plugin.js`: Bundle generado para QuickJS mediante `esbuild` (`npm run build`).
- `test/`: Suite de pruebas automatizadas y fixtures (`npm test`).
- `CHANGELOG.md` y `VERSIONS.md`: Historial y guía de compatibilidad entre versiones.

## Pruebas locales

```bash
npm install
npm run build
npm run check:built
node sdk/validate.mjs .
npm test
```
