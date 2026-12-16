# Changelog

All notable changes to the **BingeBang Kino** plugin are documented in this file.

## [1.0.0] - 2026-12-15

### Added
- Initial stable release of **BingeBang** (`bingebang-kino`) for Kino (`apiVersion: 9` base + `enhancements` for `14` Screen UI and `20` Visual Browser / Kino Social / `openFrom.routes`).
- **Home & Categories**: Live rows for Trending Movies, Trending Series, Popular Movies, Popular Series, and 4K Releases (`prefer4k` prioritization toggle), plus curated platform categories (Netflix, Max, Disney+, Prime Video, Anime) and TV Episode Calendar.
- **Search & Scoped Search**: Multi-title search using dynamic `X-BB-Search` (`bb-st` token) with automatic `403` token refresh and `within` support for discover pages.
- **Series & Episodes**: Full seasons & episodes loader with air dates, episode durations, and HD stills.
- **Playback & Fallbacks**: Multi-server playback resolution (`preferredServer` selection: Auto, Yildun, Sirius, Nashira, Wezen, Regulus, Tarazed, Markab, Vega, or BingeAPI fallback), lazy `{ label, ref }` copies, automatic Spanish subtitles (`includeSubtitles`), and clean Cloudflare Turnstile gate detection without hidden CAPTCHA bypass.
- **Kino Screen UI (`enhancements["14"]`)**: Unified phone and Android TV experience with compact merged `AppBar`, 4-destination `NavigationBar` (`Explorar`, `Catálogo`, `Calendario`, `Ajustes`), searchable genre `BottomSheet`, `heroCard`, `Skeleton` loading placeholders, `detail` route, and Kino Social draft sharing (`consumes.social`).
- **Verification & Session Management (`enhancements["20"]`)**: `kino.visualBrowser.open` (`verifyAccess`) flow and optional `bbSession` password cookie fallback for VPN/datacenter networks.
- **Automated Verification Suite**: QuickJS static scan, bundle determinism (`check:built`), manifest & output contract checks (`sdk/validate.mjs`), live fixture replay, unit tests (`test/mappers.test.mjs`, `test/share.test.mjs`, `test/screen.test.mjs`, `test/plugin.test.mjs`).
