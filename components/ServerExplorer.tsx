"use client";

import { useState } from "react";
import { Search, RotateCcw } from "lucide-react";
import {
  BINGE_SERVERS,
  PLUGIN_CAPABILITIES,
  ServerQualityFilter,
  filterCapabilities,
  filterServers,
} from "@/lib/plugin-data";

const CAPABILITY_FILTERS = [
  { id: "all", label: "Todas" },
  { id: "apiVersion 9", label: "Base (v9)" },
  { id: "enhancements 14", label: "Pantalla (v14)" },
  { id: "enhancements 20", label: "Visual y Social (v20)" },
];

export default function ServerExplorer() {
  const [capFilter, setCapFilter] = useState("all");
  const [quality, setQuality] = useState<ServerQualityFilter>("all");
  const [query, setQuery] = useState("");

  const visibleCapabilities = filterCapabilities(PLUGIN_CAPABILITIES, capFilter);
  const visibleServers = filterServers(BINGE_SERVERS, quality, query);

  return (
    <>
      <section
        id="capacidades"
        aria-labelledby="capabilities-heading"
        className="mx-auto max-w-6xl border-t border-white/10 px-6 py-16"
      >
        <div className="flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
          <div className="max-w-2xl">
            <p className="text-sm font-medium text-[#B784F7]">
              Arquitectura modular en src/
            </p>
            <h2
              id="capabilities-heading"
              className="mt-2 font-display text-2xl font-semibold tracking-tight text-[#F4EEFF] sm:text-3xl"
              style={{ textWrap: "balance" }}
            >
              Qué resuelve el plugin dentro de Kino
            </h2>
          </div>

          <div
            role="group"
            aria-label="Filtrar capacidades por nivel de API"
            className="flex flex-wrap gap-1.5 rounded-lg border border-white/10 bg-[#140E22] p-1"
          >
            {CAPABILITY_FILTERS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setCapFilter(item.id)}
                aria-pressed={capFilter === item.id}
                className={`min-h-[38px] whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-[#B784F7] ${
                  capFilter === item.id
                    ? "bg-[#B784F7] text-[#0A0612]"
                    : "text-[#C7BEE0] hover:text-[#F4EEFF]"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-8 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {visibleCapabilities.map((cap, index) => (
            <article
              key={cap.key}
              className={`rounded-xl border border-white/10 bg-[#140E22] p-6 ${
                capFilter === "all" && index === 0 ? "md:col-span-2 lg:col-span-2" : ""
              }`}
            >
              <p className="font-mono text-xs text-[#B784F7]">
                {String(index + 1).padStart(2, "0")}. {cap.apiLevel}
              </p>
              <h3 className="mt-2 font-display text-lg font-semibold text-[#F4EEFF]">
                {cap.titleEs}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#C7BEE0]">
                {cap.summaryEs}
              </p>
            </article>
          ))}
        </div>
      </section>

      <section
        id="servidores"
        aria-labelledby="servers-heading"
        className="mx-auto max-w-6xl border-t border-white/10 px-6 py-16"
      >
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl">
            <p className="text-sm font-medium text-[#B784F7]">
              Resolución directa y respaldo BingeAPI
            </p>
            <h2
              id="servers-heading"
              className="mt-2 font-display text-2xl font-semibold tracking-tight text-[#F4EEFF] sm:text-3xl"
              style={{ textWrap: "balance" }}
            >
              13 servidores configurables con prioridad automática
            </h2>
            <p className="mt-2 text-base leading-relaxed text-[#C7BEE0]">
              Elige tu nodo favorito en Ajustes o deja la selección automática para priorizar fuentes 4K con copias diferidas listas para reproducir.
            </p>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative">
              <label htmlFor="server-search" className="sr-only">
                Buscar servidor por nombre o identificador
              </label>
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#C7BEE0]"
                aria-hidden="true"
              />
              <input
                id="server-search"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar servidor (ej. Yildun o 87)"
                className="min-h-[42px] w-full rounded-lg border border-white/15 bg-[#140E22] pl-9 pr-3 text-sm text-[#F4EEFF] placeholder:text-[#C7BEE0]/60 focus:border-[#B784F7] focus:outline-none sm:w-64"
              />
            </div>

            <div
              role="group"
              aria-label="Filtrar servidores por calidad"
              className="inline-flex rounded-lg border border-white/10 bg-[#140E22] p-1"
            >
              {(["all", "4K", "HD"] as const).map((level) => (
                <button
                  key={level}
                  type="button"
                  onClick={() => setQuality(level)}
                  aria-pressed={quality === level}
                  className={`min-h-[38px] whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-[#B784F7] ${
                    quality === level
                      ? "bg-[#B784F7] text-[#0A0612]"
                      : "text-[#C7BEE0] hover:text-[#F4EEFF]"
                  }`}
                >
                  {level === "all" ? "Todos (13)" : level}
                </button>
              ))}
            </div>
          </div>
        </div>

        {visibleServers.length === 0 ? (
          <div className="mt-8 flex flex-col items-center justify-center rounded-xl border border-white/10 bg-[#140E22] p-10 text-center">
            <p className="text-base font-medium text-[#F4EEFF]">
              Ningún servidor coincide con &ldquo;{query}&rdquo; en {quality === "all" ? "todas las calidades" : quality}.
            </p>
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setQuality("all");
              }}
              className="mt-4 inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-white/15 bg-[#0A0612] px-4 py-2 text-sm font-medium text-[#F4EEFF] transition-colors hover:border-[#B784F7]"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Limpiar filtros
            </button>
          </div>
        ) : (
          <div className="mt-8 overflow-x-auto rounded-xl border border-white/10 bg-[#140E22]">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-white/10 text-xs font-medium text-[#C7BEE0]">
                  <th className="px-5 py-3.5">Orden</th>
                  <th className="px-5 py-3.5">Servidor</th>
                  <th className="px-5 py-3.5">ID</th>
                  <th className="px-5 py-3.5">Calidad</th>
                  <th className="px-5 py-3.5">Rol en reproducción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {visibleServers.map((srv) => (
                  <tr key={srv.id} className="transition-colors hover:bg-white/[0.02]">
                    <td className="px-5 py-3.5 font-mono text-xs text-[#C7BEE0] tabular-nums">
                      {String(srv.priority).padStart(2, "0")}
                    </td>
                    <td className="px-5 py-3.5 font-medium text-[#F4EEFF]">
                      {srv.name}
                    </td>
                    <td className="px-5 py-3.5 font-mono text-xs text-[#C7BEE0] tabular-nums">
                      #{srv.id}
                    </td>
                    <td className="px-5 py-3.5 font-mono text-xs font-medium text-[#B784F7]">
                      {srv.quality}
                    </td>
                    <td className="px-5 py-3.5 text-[#C7BEE0]">{srv.roleEs}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
