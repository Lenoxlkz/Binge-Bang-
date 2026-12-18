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
  // Omitimos doneWhen y userAgent a propósito para que Kino muestre el botón «Listo»
  // y ejecute la verificación con el User-Agent nativo de WebView (el mismo de browser.capture).
  const res = await kino.visualBrowser.open({
    url: targetUrl,
    title: String(title || "BingeBang").slice(0, 60),
    collect: {
      cookies: VISUAL_COOKIE_NAMES,
      html: true,
      finalUrl: true,
    },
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
      bbSession: pickText(
        "La cookie es demasiado larga (máximo 500 caracteres).",
        "Cookie value is too long (max 500 characters)."
      ),
    };
  }
  return null;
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
      "Sin sesión guardada. Abre la ventana de verificación arriba, reproduce un título, toca «Listo» y luego «Guardar».",
      "No saved session. Open the verification window above, play any title, tap Done, and then tap Save."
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
          `Acceso verificado y guardado (${outcome.names.join(", ") || "cookies"}). Si aparece el botón «Guardar» abajo, tócalo para confirmar y vuelve a reproducir.`,
          `Access verified and saved (${outcome.names.join(", ") || "cookies"}). If a "Save" button appears below, tap it to confirm and try playing again.`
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
