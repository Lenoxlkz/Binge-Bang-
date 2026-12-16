import {
  BASE_URL,
  VISUAL_COOKIE_NAMES,
  pickText,
} from "./constants.js";
import {
  clearStoredSession,
  getStoredSessionCookie,
  saveVisualBrowserSession,
} from "./client.js";
import { detectTurnstileGate } from "./mappers.js";

export async function openVisualVerificationWindow({ url, title } = {}) {
  const canVisual =
    typeof kino.visualBrowser === "object" &&
    kino.visualBrowser !== null &&
    kino.visualBrowser.available === true;

  if (!canVisual) {
    throw kino.error("unavailable", "visual_browser_unavailable", {
      userMessage: pickText(
        "La ventana visual no está disponible en este dispositivo. Pega tu cookie en ajustes.",
        "Visual browser is unavailable on this device. Paste your cookie in settings."
      ),
    });
  }

  const targetUrl = typeof url === "string" && url.startsWith("https://") ? url : `${BASE_URL}/explore`;
  // Omitimos doneWhen a propósito para que Kino muestre siempre el botón «Listo» arriba
  // y la persona pueda confirmar justo después de superar Cloudflare o cargar el reproductor.
  const res = await kino.visualBrowser.open({
    url: targetUrl,
    title: String(title || "BingeBang").slice(0, 60),
    collect: {
      cookies: VISUAL_COOKIE_NAMES,
      html: true,
      finalUrl: true,
    },
    userAgent: "browser",
    timeoutMs: 180000,
  });

  if (res?.status === "done") {
    const html = typeof res.html === "string" ? res.html : "";
    const pageStillBlocked = Boolean(html && detectTurnstileGate(html, 200, {}));
    const { saved, names, hasClearance } = saveVisualBrowserSession(res, {
      targetUrl,
      pageStillBlocked,
    });
    return {
      ok: true,
      status: "done",
      saved,
      names,
      hasClearance,
      pageStillBlocked,
      html: pageStillBlocked ? "" : html,
      finalUrl: res.finalUrl || targetUrl,
    };
  }

  return {
    ok: false,
    status: res?.status || "closed",
    saved: false,
    names: [],
    hasClearance: false,
    pageStillBlocked: false,
    html: "",
  };
}

export async function validateSettings(draft) {
  await Promise.resolve();
  const session = typeof draft?.bbSession === "string" ? draft.bbSession.trim() : "";
  if (session.length > 500) {
    return {
      accepted: false,
      fieldErrors: {
        bbSession: pickText(
          "La cookie es demasiado larga (máximo 500 caracteres).",
          "Cookie value is too long (max 500 characters)."
        ),
      },
    };
  }
  return { accepted: true };
}

export async function settingsStatus() {
  await Promise.resolve();
  const cookie = getStoredSessionCookie();
  if (cookie) {
    return {
      sessionStatus: pickText(
        "Sesión verificada activa (cookies guardadas).",
        "Verified session active (cookies saved)."
      ),
    };
  }
  return {
    sessionStatus: pickText(
      "Sin sesión guardada (acceso directo activo; si pide verificación al reproducir, usa la ventana visual).",
      "No saved session (direct mode active; if playback prompts for verification, use the visual window)."
    ),
  };
}

export async function action(key) {
  await Promise.resolve();

  if (key === "clearSession") {
    clearStoredSession();
    return {
      message: pickText(
        "Se borró la sesión guardada.",
        "Saved session cleared."
      ),
      clearSettings: ["bbSession"],
      refresh: true,
    };
  }

  if (key === "verifyAccess") {
    const outcome = await openVisualVerificationWindow({
      url: `${BASE_URL}/explore`,
      title: "BingeBang",
    });

    if (outcome.ok && outcome.saved) {
      return {
        message: pickText(
          `Acceso verificado y guardado (${outcome.names.join(", ") || "cookies"}).`,
          `Access verified and saved (${outcome.names.join(", ") || "cookies"}).`
        ),
        refresh: true,
      };
    }

    if (outcome.ok && !outcome.saved) {
      return {
        message: pickText(
          "Se tocó «Listo», pero el sitio aún no entregó cookies de verificación. Espera a que cargue la página antes de tocar «Listo».",
          "You tapped Done before verification cookies were issued. Wait for the page to finish loading before tapping Done."
        ),
        refresh: true,
      };
    }

    return {
      message: pickText(
        "Se cerró la ventana sin completar la verificación.",
        "Verification window closed before completion."
      ),
      refresh: true,
    };
  }

  throw kino.error("invalid_request", `unknown action ${key}`);
}
