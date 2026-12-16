"use client";

import { useState } from "react";
import { Check, Copy, Smartphone, Tv } from "lucide-react";
import { COMPATIBILITY_TIERS, VERIFY_COMMANDS } from "@/lib/plugin-data";

type InstallPlatform = "mobile" | "tv";

export default function CompatibilityAndInstall() {
  const [installTab, setInstallTab] = useState<InstallPlatform>("mobile");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  async function handleCopy(id: string, command: string) {
    try {
      await navigator.clipboard.writeText(command);
      setCopiedId(id);
      setTimeout(() => {
        setCopiedId((current) => (current === id ? null : current));
      }, 1800);
    } catch {
      // Clipboard unavailable in restricted context
    }
  }

  return (
    <>
      <section
        id="compatibilidad"
        aria-labelledby="compat-heading"
        className="mx-auto max-w-6xl border-t border-white/10 px-6 py-16"
      >
        <div className="max-w-2xl">
          <p className="text-sm font-medium text-[#B784F7]">
            Versionado progresivo v1.0.0
          </p>
          <h2
            id="compat-heading"
            className="mt-2 font-display text-2xl font-semibold tracking-tight text-[#F4EEFF] sm:text-3xl"
            style={{ textWrap: "balance" }}
          >
            Compatibilidad garantizada desde Kino 0.9.55
          </h2>
          <p className="mt-2 text-base leading-relaxed text-[#C7BEE0]">
            El manifiesto conserva apiVersion 9 como base para no bloquear instalaciones en versiones anteriores, activando pantalla y navegador visual mediante enhancements.
          </p>
        </div>

        <div className="mt-8 overflow-x-auto rounded-xl border border-white/10 bg-[#140E22]">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-white/10 text-xs font-medium text-[#C7BEE0]">
                <th className="px-5 py-3.5">Bloque</th>
                <th className="px-5 py-3.5">Contrato</th>
                <th className="px-5 py-3.5">Versión de Kino</th>
                <th className="px-5 py-3.5">Funciones activas</th>
                <th className="px-5 py-3.5">Si tu Kino es anterior</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {COMPATIBILITY_TIERS.map((tier) => (
                <tr key={tier.block}>
                  <td className="px-5 py-4 font-medium text-[#F4EEFF]">
                    {tier.block}
                  </td>
                  <td className="px-5 py-4 font-mono text-xs text-[#B784F7]">
                    {tier.apiVersion}
                  </td>
                  <td className="px-5 py-4 font-mono text-xs text-[#F4EEFF] tabular-nums">
                    {tier.minKino}
                  </td>
                  <td className="px-5 py-4 text-[#C7BEE0]">{tier.features}</td>
                  <td className="px-5 py-4 text-[#C7BEE0]">
                    {tier.fallbackBehavior}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section
        id="instalacion"
        aria-labelledby="install-heading"
        className="mx-auto max-w-6xl border-t border-white/10 px-6 py-16"
      >
        <div className="grid gap-10 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-6">
            <p className="text-sm font-medium text-[#B784F7]">
              Guía dentro de la app
            </p>
            <h2
              id="install-heading"
              className="mt-2 font-display text-2xl font-semibold tracking-tight text-[#F4EEFF] sm:text-3xl"
              style={{ textWrap: "balance" }}
            >
              Cómo instalar y verificar en Kino
            </h2>

            <div
              role="group"
              aria-label="Plataforma de instalación"
              className="mt-6 inline-flex rounded-lg border border-white/10 bg-[#140E22] p-1"
            >
              <button
                type="button"
                onClick={() => setInstallTab("mobile")}
                aria-pressed={installTab === "mobile"}
                className={`inline-flex min-h-[40px] items-center gap-2 whitespace-nowrap shrink-0 rounded-md px-4 py-2 text-sm font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-[#B784F7] ${
                  installTab === "mobile"
                    ? "bg-[#B784F7] text-[#0A0612]"
                    : "text-[#C7BEE0] hover:text-[#F4EEFF]"
                }`}
              >
                <Smartphone className="h-4 w-4" aria-hidden="true" />
                Celular Android
              </button>
              <button
                type="button"
                onClick={() => setInstallTab("tv")}
                aria-pressed={installTab === "tv"}
                className={`inline-flex min-h-[40px] items-center gap-2 whitespace-nowrap shrink-0 rounded-md px-4 py-2 text-sm font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-[#B784F7] ${
                  installTab === "tv"
                    ? "bg-[#B784F7] text-[#0A0612]"
                    : "text-[#C7BEE0] hover:text-[#F4EEFF]"
                }`}
              >
                <Tv className="h-4 w-4" aria-hidden="true" />
                Android TV
              </button>
            </div>

            {installTab === "mobile" ? (
              <ol className="mt-6 space-y-4">
                <li className="rounded-xl border border-white/10 bg-[#140E22] p-5">
                  <p className="font-mono text-xs text-[#B784F7]">Paso 01</p>
                  <p className="mt-1 font-medium text-[#F4EEFF]">
                    Abre Kino y entra en Ajustes &rarr; Plugins &rarr; Agregar un plugin
                  </p>
                  <p className="mt-1 text-sm text-[#C7BEE0]">
                    Elige instalar desde repositorio público o pega la URL directa de tu archivo <code className="font-mono text-xs text-[#F4EEFF]">kino-plugin.json</code>.
                  </p>
                </li>
                <li className="rounded-xl border border-white/10 bg-[#140E22] p-5">
                  <p className="font-mono text-xs text-[#B784F7]">Paso 02</p>
                  <p className="mt-1 font-medium text-[#F4EEFF]">
                    Revisa la hoja de permisos y pulsa Instalar
                  </p>
                  <p className="mt-1 text-sm text-[#C7BEE0]">
                    Verás los permisos declarados para navegación visual, subtítulos y reproducción directa o vía BingeAPI.
                  </p>
                </li>
                <li className="rounded-xl border border-white/10 bg-[#140E22] p-5">
                  <p className="font-mono text-xs text-[#B784F7]">Paso 03</p>
                  <p className="mt-1 font-medium text-[#F4EEFF]">
                    Verifica el acceso si usas VPN o red corporativa
                  </p>
                  <p className="mt-1 text-sm text-[#C7BEE0]">
                    Si al reproducir aparece un reto de seguridad, entra a Ajustes de BingeBang y pulsa <strong>Verificar acceso en BingeBang</strong> para abrir la ventana visual.
                  </p>
                </li>
              </ol>
            ) : (
              <ol className="mt-6 space-y-4">
                <li className="rounded-xl border border-white/10 bg-[#140E22] p-5">
                  <p className="font-mono text-xs text-[#B784F7]">Paso 01</p>
                  <p className="mt-1 font-medium text-[#F4EEFF]">
                    En Kino para TV, abre el menú lateral &rarr; Plugins &rarr; Agregar
                  </p>
                  <p className="mt-1 text-sm text-[#C7BEE0]">
                    Ingresa el repositorio del plugin con el teclado en pantalla o desde la app compañera de tu celular y confirma Instalar.
                  </p>
                </li>
                <li className="rounded-xl border border-white/10 bg-[#140E22] p-5">
                  <p className="font-mono text-xs text-[#B784F7]">Paso 02</p>
                  <p className="mt-1 font-medium text-[#F4EEFF]">
                    Abre el explorador BingeBang desde el menú o Ajustes
                  </p>
                  <p className="mt-1 text-sm text-[#C7BEE0]">
                    Cada tarjeta y botón tiene foco optimizado para navegar con las flechas del control remoto y volver atrás con Back.
                  </p>
                </li>
                <li className="rounded-xl border border-white/10 bg-[#140E22] p-5">
                  <p className="font-mono text-xs text-[#B784F7]">Paso 03</p>
                  <p className="mt-1 font-medium text-[#F4EEFF]">
                    Respaldo manual si tu TV no tiene WebView
                  </p>
                  <p className="mt-1 text-sm text-[#C7BEE0]">
                    Si tu dispositivo TV no abre navegador visual, pega la cookie <code className="font-mono text-xs text-[#F4EEFF]">bb_session</code> en el campo opcional de Ajustes del plugin.
                  </p>
                </li>
              </ol>
            )}
          </div>

          <div className="min-w-0 lg:col-span-6">
            <p className="text-sm font-medium text-[#B784F7]">
              Comprobación repetible
            </p>
            <h3 className="mt-2 font-display text-2xl font-semibold tracking-tight text-[#F4EEFF]">
              Comandos de validación local
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-[#C7BEE0]">
              Antes de actualizar versiones en <code className="font-mono text-xs text-[#F4EEFF]">CHANGELOG.md</code>, ejecuta estos comandos para validar el paquete QuickJS y el contrato oficial de Kino.
            </p>

            <div className="mt-6 space-y-3">
              {VERIFY_COMMANDS.map((cmd) => {
                const isCopied = copiedId === cmd.id;
                return (
                  <div
                    key={cmd.id}
                    className="min-w-0 rounded-xl border border-white/10 bg-[#140E22] p-4"
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <p className="text-sm font-medium text-[#F4EEFF]">
                          {cmd.label}
                        </p>
                        <p className="mt-0.5 text-xs text-[#C7BEE0]">
                          {cmd.purpose}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopy(cmd.id, cmd.command)}
                        aria-label={`Copiar comando: ${cmd.label}`}
                        className="inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-white/15 bg-[#0A0612] px-3 py-1.5 text-xs font-medium text-[#F4EEFF] transition-colors hover:border-[#B784F7]"
                      >
                        {isCopied ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-[#B784F7]" aria-hidden="true" />
                            Copiado
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                            Copiar
                          </>
                        )}
                      </button>
                    </div>
                    <pre className="mt-3 max-w-full overflow-x-auto rounded-lg border border-white/10 bg-[#0A0612] px-3 py-2 font-mono text-xs text-[#B784F7]">
                      <code>{cmd.command}</code>
                    </pre>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
