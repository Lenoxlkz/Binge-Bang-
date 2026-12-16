"use client";

import { useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  ArrowLeft,
  Calendar,
  Compass,
  Film,
  Play,
  Share2,
  SlidersHorizontal,
  Smartphone,
  Tv,
  X,
} from "lucide-react";
import { PREVIEW_SAMPLE_TITLES } from "@/lib/plugin-data";

type DeviceMode = "phone" | "tv";
type PreviewTab = "explore" | "catalog" | "calendar" | "settings";
type LangMode = "es" | "en";

const PLATFORMS = ["Todas", "Netflix", "Max / HBO", "Disney+", "Prime Video", "Crunchyroll"];

export default function KinoPreview() {
  const [device, setDevice] = useState<DeviceMode>("phone");
  const [tab, setTab] = useState<PreviewTab>("explore");
  const [lang, setLang] = useState<LangMode>("es");
  const [platform, setPlatform] = useState<string>("Todas");
  const [selectedTitleId, setSelectedTitleId] = useState<string | null>(null);
  const [shareDraftOpen, setShareDraftOpen] = useState(false);
  const [prefer4k, setPrefer4k] = useState(false);

  const selectedTitle =
    PREVIEW_SAMPLE_TITLES.explore.find((item) => item.id === selectedTitleId) || null;

  const isEn = lang === "en";

  const copy = {
    explore: isEn ? "Explore" : "Explorar",
    catalog: isEn ? "Catalog" : "Catálogo",
    calendar: isEn ? "Calendar" : "Calendario",
    settings: isEn ? "Settings" : "Ajustes",
    featured: isEn ? "Featured 4K Pick" : "Destacado en 4K",
    heroDesc: isEn
      ? "Multi-server resolution, Spanish subtitles, and live genre filtering inside Kino."
      : "Reproducción multi-servidor, subtítulos automáticos en español y filtros en vivo dentro de Kino.",
    watch: isEn ? "Play on Yildun" : "Ver en Yildun",
    share: isEn ? "Share to Kino Social" : "Compartir en Kino Social",
    draftTitle: isEn ? "Kino Social Draft" : "Borrador para Kino Social",
    modeHint:
      device === "tv"
        ? isEn
          ? "TV Mode · D-pad focus ring on controls"
          : "Modo TV · Anillo de foco en controles"
        : isEn
          ? "Phone Mode · Compact merged bar"
          : "Modo Celular · Barra compacta fusionada",
    shareNotice: isEn
      ? "Opens editable Kino Social wall draft. Never posts without your tap."
      : "Abre un borrador editable en el muro de Kino Social. Nunca publica sin tu confirmación.",
  };

  return (
    <section
      id="vista-previa"
      aria-labelledby="preview-heading"
      className="mx-auto max-w-6xl px-6 py-16"
    >
      <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
        <div className="max-w-2xl">
          <p className="text-sm font-medium text-[#B784F7]">
            Pantalla unificada · apiVersion 14
          </p>
          <h2
            id="preview-heading"
            className="mt-2 font-display text-2xl font-semibold tracking-tight text-[#F4EEFF] sm:text-3xl"
            style={{ textWrap: "balance" }}
          >
            Un mismo árbol para celular y Android TV
          </h2>
          <p className="mt-3 text-base leading-relaxed text-[#C7BEE0]">
            Prueba las rutas reales del plugin: navegación de cuatro destinos, filtros combinables por plataforma y foco de control remoto en televisor.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div
            role="group"
            aria-label="Selector de dispositivo"
            className="inline-flex rounded-lg border border-white/10 bg-[#140E22] p-1"
          >
            <button
              type="button"
              onClick={() => setDevice("phone")}
              aria-pressed={device === "phone"}
              className={`inline-flex min-h-[40px] items-center gap-2 whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-sm font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B784F7] ${
                device === "phone"
                  ? "bg-[#B784F7] text-[#0A0612]"
                  : "text-[#C7BEE0] hover:text-[#F4EEFF]"
              }`}
            >
              <Smartphone className="h-4 w-4" aria-hidden="true" />
              Celular
            </button>
            <button
              type="button"
              onClick={() => setDevice("tv")}
              aria-pressed={device === "tv"}
              className={`inline-flex min-h-[40px] items-center gap-2 whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-sm font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B784F7] ${
                device === "tv"
                  ? "bg-[#B784F7] text-[#0A0612]"
                  : "text-[#C7BEE0] hover:text-[#F4EEFF]"
              }`}
            >
              <Tv className="h-4 w-4" aria-hidden="true" />
              Android TV
            </button>
          </div>

          <div
            role="group"
            aria-label="Idioma de la pantalla"
            className="inline-flex rounded-lg border border-white/10 bg-[#140E22] p-1"
          >
            <button
              type="button"
              onClick={() => setLang("es")}
              aria-pressed={lang === "es"}
              className={`min-h-[40px] whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-sm font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B784F7] ${
                lang === "es"
                  ? "bg-white/15 text-[#F4EEFF]"
                  : "text-[#C7BEE0] hover:text-[#F4EEFF]"
              }`}
            >
              ES
            </button>
            <button
              type="button"
              onClick={() => setLang("en")}
              aria-pressed={lang === "en"}
              className={`min-h-[40px] whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-sm font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B784F7] ${
                lang === "en"
                  ? "bg-white/15 text-[#F4EEFF]"
                  : "text-[#C7BEE0] hover:text-[#F4EEFF]"
              }`}
            >
              EN
            </button>
          </div>
        </div>
      </div>

      <div className="mt-8 rounded-2xl border border-white/10 bg-[#140E22] p-6">
        <div
          className={`mx-auto transition-all duration-200 ${
            device === "phone" ? "max-w-md" : "max-w-4xl"
          }`}
          data-testid="kino-screen-frame"
          data-device={device}
        >
          {/* Barra superior compacta (mergeWithKinoBar: true, dense: true) */}
          <div className="flex items-center justify-between border-b border-white/10 pb-4">
            <div className="flex items-center gap-3">
              {selectedTitle ? (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedTitleId(null);
                    setShareDraftOpen(false);
                  }}
                  aria-label="Volver al listado"
                  className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-white/15 text-[#F4EEFF] transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-[#B784F7]"
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                </button>
              ) : (
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-white/10 bg-[#0A0612] text-[#B784F7]">
                  <X className="h-4 w-4" aria-hidden="true" />
                </span>
              )}
              <div>
                <p className="text-sm font-semibold text-[#F4EEFF]">
                  {selectedTitle
                    ? isEn
                      ? selectedTitle.titleEn
                      : selectedTitle.titleEs
                    : "BingeBang"}
                </p>
                <p className="text-xs text-[#C7BEE0]">
                  {copy.modeHint}
                </p>
              </div>
            </div>

            <span className="font-mono text-xs text-[#C7BEE0] tabular-nums">
              {selectedTitle ? "route: detail" : `tab: ${tab}`}
            </span>
          </div>

          {/* Contenido de pantalla */}
          <div className="mt-5 min-h-[300px]">
            <AnimatePresence mode="wait">
              {selectedTitle ? (
                <motion.div
                  key={`detail-${selectedTitle.id}`}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.16 }}
                  className="space-y-5"
                >
                  <div className="rounded-xl border border-white/10 bg-[#0A0612] p-5">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#C7BEE0]">
                      <span>{selectedTitle.year}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{selectedTitle.rating} ★</span>
                      <span aria-hidden="true">·</span>
                      <span>{selectedTitle.genreEs}</span>
                      <span aria-hidden="true">·</span>
                      <span className="text-[#B784F7]">{selectedTitle.badge}</span>
                    </div>
                    <h3 className="mt-2 font-display text-xl font-semibold text-[#F4EEFF]">
                      {isEn ? selectedTitle.titleEn : selectedTitle.titleEs}
                    </h3>
                    <p className="mt-2 text-sm leading-relaxed text-[#C7BEE0]">
                      {copy.heroDesc}
                    </p>

                    <div className="mt-5 flex flex-wrap gap-3">
                      <button
                        type="button"
                        onClick={() => setShareDraftOpen(false)}
                        className={`inline-flex min-h-[40px] items-center gap-2 whitespace-nowrap shrink-0 rounded-lg bg-[#B784F7] px-4 py-2 text-sm font-semibold text-[#0A0612] transition-colors hover:bg-[#C99FF9] ${
                          device === "tv" ? "ring-2 ring-[#F4EEFF] ring-offset-2 ring-offset-[#0A0612]" : ""
                        }`}
                      >
                        <Play className="h-4 w-4" aria-hidden="true" />
                        {copy.watch}
                      </button>

                      <button
                        type="button"
                        onClick={() => setShareDraftOpen((v) => !v)}
                        aria-expanded={shareDraftOpen}
                        className="inline-flex min-h-[40px] items-center gap-2 whitespace-nowrap shrink-0 rounded-lg border border-white/15 bg-[#140E22] px-4 py-2 text-sm font-medium text-[#F4EEFF] transition-colors hover:border-[#B784F7]"
                      >
                        <Share2 className="h-4 w-4" aria-hidden="true" />
                        {copy.share}
                      </button>
                    </div>
                  </div>

                  {shareDraftOpen && (
                    <div className="rounded-xl border border-[#B784F7]/40 bg-[#0A0612] p-4">
                      <p className="text-sm font-medium text-[#F4EEFF]">
                        {copy.draftTitle}
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-[#C7BEE0]">
                        {copy.shareNotice}
                      </p>
                    </div>
                  )}
                </motion.div>
              ) : (
                <motion.div
                  key={`tab-${tab}`}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.16 }}
                  className="space-y-4"
                >
                  {tab === "explore" && (
                    <>
                      <div className="rounded-xl border border-white/10 bg-[#0A0612] p-5">
                        <p className="text-xs font-medium text-[#B784F7]">
                          {copy.featured} · 2024 · Yildun 4K
                        </p>
                        <h3 className="mt-1.5 font-display text-lg font-semibold text-[#F4EEFF]">
                          Dune: Parte Dos
                        </h3>
                        <p className="mt-1.5 text-sm leading-relaxed text-[#C7BEE0]">
                          {copy.heroDesc}
                        </p>
                      </div>

                      <div
                        className={`grid gap-3 ${
                          device === "tv" ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4" : "grid-cols-1 sm:grid-cols-2"
                        }`}
                      >
                        {PREVIEW_SAMPLE_TITLES.explore.map((item, idx) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => setSelectedTitleId(item.id)}
                            className={`flex flex-col items-start rounded-xl border bg-[#0A0612] p-3.5 text-left transition-colors duration-150 hover:border-[#B784F7] focus-visible:outline-2 focus-visible:outline-[#B784F7] ${
                              device === "tv" && idx === 0
                                ? "border-[#B784F7] ring-2 ring-[#B784F7]/50"
                                : "border-white/10"
                            }`}
                          >
                            <span className="text-xs text-[#C7BEE0] tabular-nums">
                              {item.year} · {item.rating} ★
                            </span>
                            <span className="mt-1.5 line-clamp-1 font-display text-sm font-semibold text-[#F4EEFF]">
                              {isEn ? item.titleEn : item.titleEs}
                            </span>
                            <span className="mt-1 text-xs text-[#B784F7]">
                              {item.badge}
                            </span>
                          </button>
                        ))}
                      </div>
                    </>
                  )}

                  {tab === "catalog" && (
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center gap-2">
                        {PLATFORMS.map((plat) => (
                          <button
                            key={plat}
                            type="button"
                            onClick={() => setPlatform(plat)}
                            aria-pressed={platform === plat}
                            className={`min-h-[36px] whitespace-nowrap shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors duration-150 ${
                              platform === plat
                                ? "bg-[#B784F7] text-[#0A0612]"
                                : "border border-white/10 bg-[#0A0612] text-[#C7BEE0] hover:text-[#F4EEFF]"
                            }`}
                          >
                            {plat}
                          </button>
                        ))}
                      </div>
                      <div className="rounded-xl border border-white/10 bg-[#0A0612] p-4">
                        <p className="text-sm font-medium text-[#F4EEFF]">
                          Catálogo activo: {platform}
                        </p>
                        <p className="mt-1 text-xs text-[#C7BEE0]">
                          Consulta /api/discover con ordenamiento por popularidad, calificación o fecha reciente y hoja inferior buscable de 21 géneros.
                        </p>
                      </div>
                    </div>
                  )}

                  {tab === "calendar" && (
                    <div className="space-y-2.5">
                      {PREVIEW_SAMPLE_TITLES.calendar.map((entry) => (
                        <div
                          key={`${entry.show}-${entry.episode}`}
                          className="flex items-center justify-between rounded-xl border border-white/10 bg-[#0A0612] px-4 py-3"
                        >
                          <div>
                            <p className="text-sm font-medium text-[#F4EEFF]">
                              {entry.show}
                            </p>
                            <p className="mt-0.5 text-xs text-[#C7BEE0]">
                              {entry.dayEs} · {entry.platform}
                            </p>
                          </div>
                          <div className="text-right font-mono text-xs text-[#B784F7] tabular-nums">
                            <p>{entry.episode}</p>
                            <p className="text-[#C7BEE0]">{entry.time}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {tab === "settings" && (
                    <div className="space-y-3 rounded-xl border border-white/10 bg-[#0A0612] p-4">
                      <div className="flex items-center justify-between gap-4 border-b border-white/10 pb-3">
                        <div>
                          <p className="text-sm font-medium text-[#F4EEFF]">
                            Priorizar estrenos 4K en Inicio
                          </p>
                          <p className="text-xs text-[#C7BEE0]">
                            Mueve la fila de lanzamientos 4K al inicio de Kino
                          </p>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={prefer4k}
                          onClick={() => setPrefer4k((v) => !v)}
                          className={`min-h-[36px] whitespace-nowrap shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                            prefer4k
                              ? "bg-[#B784F7] text-[#0A0612]"
                              : "border border-white/15 bg-[#140E22] text-[#C7BEE0]"
                          }`}
                        >
                          {prefer4k ? "Activado" : "Desactivado"}
                        </button>
                      </div>
                      <div className="flex items-center justify-between gap-4">
                        <div>
                          <p className="text-sm font-medium text-[#F4EEFF]">
                            Verificar acceso en BingeBang
                          </p>
                          <p className="text-xs text-[#C7BEE0]">
                            Abre visualBrowser si tu red o VPN activa Cloudflare Turnstile
                          </p>
                        </div>
                        <span className="font-mono text-xs text-[#B784F7]">
                          apiVersion 20
                        </span>
                      </div>
                    </div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* NavigationBar de 4 destinos */}
          <nav
            aria-label="Destinos de pantalla en Kino"
            className="mt-5 grid grid-cols-4 gap-2 border-t border-white/10 pt-4"
          >
            {(
              [
                { id: "explore", label: copy.explore, icon: Compass },
                { id: "catalog", label: copy.catalog, icon: Film },
                { id: "calendar", label: copy.calendar, icon: Calendar },
                { id: "settings", label: copy.settings, icon: SlidersHorizontal },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = !selectedTitle && tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSelectedTitleId(null);
                    setShareDraftOpen(false);
                    setTab(item.id);
                  }}
                  aria-current={active ? "page" : undefined}
                  className={`flex min-h-[44px] flex-col items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-[#B784F7] ${
                    active
                      ? "bg-[#B784F7]/15 text-[#B784F7]"
                      : "text-[#C7BEE0] hover:bg-white/5 hover:text-[#F4EEFF]"
                  }`}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  <span className="whitespace-nowrap">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </div>
    </section>
  );
}
