export default function TopBar() {
  return (
    <header className="border-b border-white/10 bg-[#0A0612]">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-6 py-4">
        <a
          href="#inicio"
          className="whitespace-nowrap shrink-0 font-display text-lg font-bold tracking-tight text-[#F4EEFF] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#B784F7]"
        >
          BingeBang
        </a>

        <nav
          aria-label="Navegación principal"
          className="hidden md:flex items-center gap-6 text-sm font-medium text-[#C7BEE0]"
        >
          <a
            href="#vista-previa"
            className="whitespace-nowrap shrink-0 transition-colors duration-150 hover:text-[#F4EEFF] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#B784F7]"
          >
            Vista previa
          </a>
          <a
            href="#capacidades"
            className="whitespace-nowrap shrink-0 transition-colors duration-150 hover:text-[#F4EEFF] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#B784F7]"
          >
            Capacidades
          </a>
          <a
            href="#servidores"
            className="whitespace-nowrap shrink-0 transition-colors duration-150 hover:text-[#F4EEFF] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#B784F7]"
          >
            Servidores
          </a>
          <a
            href="#instalacion"
            className="whitespace-nowrap shrink-0 transition-colors duration-150 hover:text-[#F4EEFF] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#B784F7]"
          >
            Instalación
          </a>
        </nav>

        <div className="shrink-0">
          <a
            href="#instalacion"
            className="inline-flex min-h-[40px] items-center justify-center whitespace-nowrap shrink-0 rounded-lg bg-[#B784F7] px-4 py-2 text-sm font-semibold text-[#0A0612] transition-colors duration-150 hover:bg-[#C99FF9] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F4EEFF]"
          >
            Instalar en Kino
          </a>
        </div>
      </div>
    </header>
  );
}
