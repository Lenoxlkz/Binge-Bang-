# Changelog

All notable changes to the **BingeBang Kino** plugin are documented in this file.

## [1.0.8] - 2026-12-17

### Fixed
- **Single Settings Verification Window & Native WebView Cookie Consistency**: Removed the duplicate pre-playback verification dialog/popup (`verifyPendingPlay` / `promptVerifyPlay`) so tapping Play starts playback directly, kept a single verification window in **Settings** (`verifyAccess`), and omitted the forced Chrome `userAgent: "browser"` override so `cf_clearance` and `bb_session` bind under Android WebView's exact native UA (`; wv`) shared with `kino.browser.capture`.
- **Clean WebView Capture Recovery & Timeout Trim**: Started `capturePlayPageSession` cleanly in native WebView mode when no non-`wv` UA is present, triggered Pass 2 retry even when `cdn-cgi` challenge noise matches `alsoMatch`, recovered `403` play pages via native WebView when verified cookies exist, trimmed `resolveBingeApiRef` timeouts to `12 s`, and fixed `validateSettings` to return `null` or field-error maps per Kino's SDK contract.

### Added
- **Home Verification Banner & 8-Step Settings Guide**: Added an **Explore** `MaterialBanner` with an automatic **"Ir a Ajustes"** (`openSettingsTab`) shortcut, updated the detail secondary button to jump straight back to Settings, and added a clear 8-step guide inside Settings covering Play → load → **«Listo»** → **«Guardar»** and periodic re-verification.

## [1.0.7] - 2026-12-17

### Fixed
- **UA-Consistent `capturePlayPageSession` Retry & Full Player Capture Visibility**: Expanded `alsoMatch` on `/movie/play/...` & `/tv/play/...` captures to observe `/api/player/env`, `/api/player/resolve`, `/api/player/gate`, `cdn-cgi`, and `bingeapi.st` embeds alongside `/api/player/sources` (`15 s` window), added automatic Pass 2 retry without stored Chrome `Cookie`/`User-Agent` overrides when Pass 1 yields `0` media and `0` requests (preventing Cloudflare subrequest `; wv` vs Chrome UA mismatches), and followed any captured `bingeapi.st` embed URL directly.
- **Multi-Candidate Stream Prioritization & Extended Ticket Extraction**: Ranked all playable URLs (`.m3u8` > `.mpd` > `.mp4` > `master.txt` > `workers.dev/*.txt`) across responses and HTML instead of stopping at a single `.txt` candidate, added contextual `X-BB-Ticket` / `atob()` / `data-t` ticket extraction + full head/tail preservation in `condenseVerifiedHtml()`, and isolated `resolveBingeApiRef()` from `bingebang.sx` Chrome `User-Agent` overrides while sending `Referer: https://bingebang.sx/`.

## [1.0.6] - 2026-12-17

### Fixed
- **Dynamic `X-BB-Ticket` Capture & `403` Recovery (`resolve()` / `srv|`)**: Added authenticated `kino.browser.capture(playUrl)` recovery when `/movie/play/...` or `/tv/play/...` returns HTTP `200` without an inline ticket and `/api/player/sources` replies `403`, harvesting the live `x-bb-ticket` request header and fresh cookies directly from WebView execution, caching the ticket per play URL for lazy server switches (`srv|`), and removing spurious `X-Requested-With: XMLHttpRequest` headers from player API requests.
- **Prevent Early `captureAll` Settle on Encrypted `.txt` Payloads**: Moved `workers.dev/*.txt` and `master.txt` from `match` to `alsoMatch` inside `captureUrlWithHints()` (with `returnCookiesOnTimeout: true`) so Yildun's encrypted `"~'8..."` `.txt` payloads never trigger the 1-second settle abort before real `.m3u8`/`.mpd`/`.mp4` streams or player requests load.
- **Download Config Ticket Guard**: Excluded `data-download-config` JSON payloads in `extractTicketFromHtml()` so download tickets are never misread as `X-BB-Ticket`.

## [1.0.5] - 2026-12-17

### Fixed
- **Strict Stream Validation (`resolve()`) & Ticketless Sources Lookup**: Validated every HLS/DASH/`.txt`/embed stream candidate via real `#EXTM3U`/`<MPD>` verification before handing it to ExoPlayer (preventing `parsing_manifest_malformed` `container=hls` on HTML decoys or `.ts` segments), and continued querying `/api/player/sources` on clean HTTP `200` play pages even when no inline `bb-ticket` meta tag is found.
- **Catalog Genre Filter (`genres=` + Movie/TV TMDB Mapping)**: Fixed `/api/discover/movie` and `/api/discover/tv` requests in both Screen Catalog and Browse to send **`genres=`** (plural) instead of `genre=`, normalized Movie vs TV TMDB genre IDs (Action `28`→`10759`, Sci-Fi `878`→`10765`, etc.), normalized `"all"` provider, and rendered all 21 genres in the selector sheet.
- **Catalog "Cargar más" Persistence**: Saved `page` and `hasMore` alongside cached catalog items (and calendar `week` metadata) so switching tabs or reopening the screen never falsely locks **Cargar más** as `"No hay más que mostrar"`.

## [1.0.4] - 2026-12-16

### Fixed
- **64 KiB Screen State Overflow / Tab Lockout**: Moved large Explore, Catalog (up to 96 items), Calendar (up to 4 weeks), Search, and Detail arrays out of Kino `screen` `state` into JSON-serialized `kino.storage`, keeping `state` under 1 KB so tapping **Cargar más** in Calendar or Catalog never freezes tab navigation (`NavigationBar`).
- **Real `kino.storage` String Serialization & `.remove()`**: Fixed `kino.storage.set` storing raw JS objects as `"[object Object]"` (`bb_verified_play_page_v1`, TMDB ID map, screen caches) by serializing with `JSON.stringify`/`JSON.parse`, condensed verified player HTML under 28 KB, and fixed `clearStoredSession()` calling non-existent `.delete()` instead of `.remove()`.
- **Playback Resolution & Timeout Prevention (`resolve()`)**: Eliminated the 20 s cookieless `kino.browser.capture(playUrl)` fallback hang on `bingebang.sx`, sent bare `GET /api/player/sources` first before falling back to query params, added probing/HLS support for `workers.dev/*.txt` manifests, recognized `bb-ticket` inside verified Visual Browser HTML even when OkHttp recheck gets 403, and added `kino.log()` playback diagnostics.

## [1.0.3] - 2026-12-16

### Fixed
- **Browser Capture Signature & `media[]` Extraction**: Fixed every `kino.browser.capture(url, options)` call in `resolve()` (previously passed a single options object `{ url }`, causing `invalid_request: the address must be http or https`), extracted the resolved stream from `cap.media[0]` / `cap.requests[]` instead of non-existent `cap.url`, kept `autoplay` enabled for embed players, and converted blocked fallback captures into a clean `auth_required` signal.

## [1.0.2] - 2026-12-16

### Fixed
- **Cloudflare Cookie Persistence & Playback Resolution**: Bypassed `kino.fetch`'s separate `CookieJar` (`cookies: false`) so saved `cf_clearance`, `bb_session`, and related cookies from `kino.visualBrowser` are never overwritten or duplicated, matched `Sec-CH-UA` headers to the visual browser's Chrome `User-Agent`, cleared stale `kino.cookies`, added `iframeUrl` embed capture in primary resolution (`resolve()`), and cached verified player HTML (`collect.html`) as a fallback if Cloudflare challenges OkHttp's TLS fingerprint.
- **No-More-To-Show Tolerance (Calendar & Catalog)**: Deduplicated calendar weeks by ISO date, disabled the load-more button (`enabled: false`) alongside a `"No hay más que mostrar"` banner once `has_more` is false or no new items remain, and short-circuited `loadMoreCalendar` / `loadMoreCatalog` so exhausted feeds trigger zero unnecessary network requests.

## [1.0.1] - 2026-12-16

### Fixed
- **Visual Browser ("Listo" & Cookies)**: Removed `doneWhen` so Kino always displays the **Listo / Done** confirmation button in the verification window, collected `cf_clearance`, `bb_session`, and `__cf_bm` directly with `userAgent: "browser"`, and persisted the matching `User-Agent` so Cloudflare clearance stays valid across `kino.fetch` and video stream requests.
- **Load More Pagination**: Fixed `buildCatalogBody` truncating `titleGrid` back to 18 items, chunked grids cleanly under Kino's 60-title limit so every `"Cargar más"` tap shows newly fetched pages, added multi-week `"Cargar más episodios"` in Calendar, and fixed `browse()` so Popular Movies/Series paginate via `discover:*`.
- **Pre-Playback Exact Video Verification**: Added a pre-playback probe (`preparePlay`) before starting or navigating to playback that detects Cloudflare gates on the exact video URL (`/movie/play/...` or `/tv/play/...`), prompts the user via an interactive dialog to open the visual verification window directly on that video URL, saves the cookies + User-Agent, and launches playback automatically—re-prompting cleanly whenever verification is needed again.
- **Calendar Images & Metadata**: Mapped `show_backdrop`, `still_path`, `show_url`, `season`, and `episode` from `/api/tv/calendar` so episode posters, backdrops, and `T#·E#` badges display properly in both the Calendar tab and Kino Browse.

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
