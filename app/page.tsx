import TopBar from "@/components/TopBar";
import KinoPreview from "@/components/KinoPreview";
import ServerExplorer from "@/components/ServerExplorer";
import CompatibilityAndInstall from "@/components/CompatibilityAndInstall";

export default function HomePage() {
  return (
    <div id="inicio" className="min-h-screen bg-[#0A0612] text-[#F4EEFF]">
      <TopBar />

      <main>
        <section className="mx-auto max-w-6xl px-6 pb-14 pt-16 sm:pt-20">
          <div className="max-w-3xl">
            <p className="text-sm font-medium text-[#B784F7]">
              Plugin BingeBang para Kino · Versión 1.0.0
            </p>
            <h1
              className="mt-3 font-display text-4xl font-bold tracking-tight text-[#F4EEFF] sm:text-5xl lg:text-6xl"
              style={{ textWrap: "balance" }}
            >
              Películas y series en 4K para Kino en celular y Android TV
            </h1>
            <p className="mt-5 max-w-2xl text-base leading-relaxed text-[#C7BEE0] sm:text-lg">
              Integra el catálogo completo de BingeBang con 13 servidores de reproducción, filtros combinables por plataforma, calendario semanal en hora de Colombia y subtítulos automáticos en español.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-4">
              <a
                href="#vista-previa"
                className="inline-flex min-h-[44px] items-center justify-center whitespace-nowrap shrink-0 rounded-lg bg-[#B784F7] px-5 py-2.5 text-sm font-semibold text-[#0A0612] transition-colors duration-150 hover:bg-[#C99FF9] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F4EEFF]"
              >
                Explorar pantalla en vivo
              </a>
              <a
                href="#instalacion"
                className="inline-flex min-h-[44px] items-center justify-center whitespace-nowrap shrink-0 rounded-lg border border-white/15 bg-[#140E22] px-5 py-2.5 text-sm font-medium text-[#F4EEFF] transition-colors duration-150 hover:border-[#B784F7] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B784F7]"
              >
                Ver pasos de instalación
              </a>
            </div>
          </div>

          <dl className="mt-12 grid grid-cols-2 gap-4 border-t border-white/10 pt-8 sm:grid-cols-4">
            <div>
              <dt className="text-xs text-[#C7BEE0]">Compatibilidad base</dt>
              <dd className="mt-1 font-mono text-base font-semibold text-[#F4EEFF] tabular-nums sm:text-lg">
                Kino 0.9.55+
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[#C7BEE0]">Servidores disponibles</dt>
              <dd className="mt-1 font-mono text-base font-semibold text-[#F4EEFF] tabular-nums sm:text-lg">
                13 nodos (4K/HD)
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[#C7BEE0]">Pruebas automatizadas</dt>
              <dd className="mt-1 font-mono text-base font-semibold text-[#F4EEFF] tabular-nums sm:text-lg">
                12 / 12 offline
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[#C7BEE0]">Cobertura de idioma</dt>
              <dd className="mt-1 font-mono text-base font-semibold text-[#F4EEFF] tabular-nums sm:text-lg">
                24 / 24 ES y EN
              </dd>
            </div>
          </dl>
        </section>

        <KinoPreview />
        <ServerExplorer />
        <CompatibilityAndInstall />
      </main>

      <footer className="border-t border-white/10 bg-[#0A0612]">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-6 py-8 text-sm text-[#C7BEE0] sm:flex-row sm:items-center sm:justify-between">
          <p className="font-display font-medium text-[#F4EEFF]">
            BingeBang Kino
          </p>
          <p className="text-xs text-[#C7BEE0]">
            Plugin QuickJS en kino-plugin/ · Textos bilingües ES / EN · Compatible con Kino Móvil y Android TV
          </p>
        </div>
      </footer>
    </div>
  );
}
