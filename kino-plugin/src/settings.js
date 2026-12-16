import {
  BASE_URL,
  STORAGE_SEARCH_TOKEN_KEY,
  STORAGE_SESSION_COOKIE_KEY,
  pickText,
} from "./constants.js";
import { getStoredSessionCookie } from "./client.js";

export async function validateSettings(draft) {
  await Promise.resolve();
  const session = typeof draft?.bbSession === "string" ? draft.bbSession.trim() : "";
  if (session.length > 2048) {
    return {
      accepted: false,
      fieldErrors: {
        bbSession: pickText(
          "La cookie es demasiado larga (máximo 2048 caracteres).",
          "Cookie value is too long (max 2048 characters)."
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
        "Sesión verificada activa (cookie guardada).",
        "Verified session active (cookie saved)."
      ),
    };
  }
  return {
    sessionStatus: pickText(
      "Sin sesión manual (acceso directo activo; solo se requiere si tu VPN pide verificación).",
      "No manual session (direct mode active; only needed if your VPN triggers verification)."
    ),
  };
}

export async function action(key) {
  await Promise.resolve();

  if (key === "clearSession") {
    try {
      kino.storage.delete(STORAGE_SESSION_COOKIE_KEY);
      kino.storage.delete(STORAGE_SEARCH_TOKEN_KEY);
    } catch {
      // ignore
    }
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
    const canVisual =
      typeof kino.visualBrowser === "object" &&
      kino.visualBrowser !== null &&
      kino.visualBrowser.available === true;

    if (!canVisual) {
      throw kino.error("unavailable", "visual_browser_unavailable", {
        userMessage: pickText(
          "La ventana visual no está disponible en este dispositivo. Pega tu cookie bb_session en ajustes.",
          "Visual browser is unavailable on this device. Paste your bb_session cookie in settings."
        ),
      });
    }

    const res = await kino.visualBrowser.open({
      url: `${BASE_URL}/explore`,
      title: "BingeBang",
      doneWhen: { cookies: ["bb_session"] },
      collect: {
        cookies: ["bb_session"],
        storeAs: { setting: "bbSession", format: "header" },
      },
      timeoutMs: 180000,
    });

    if (res?.status === "done") {
      if (res.cookies && typeof res.cookies.bb_session === "string") {
        try {
          kino.storage.set(STORAGE_SESSION_COOKIE_KEY, `bb_session=${res.cookies.bb_session}`, {
            ttlMs: 24 * 60 * 60 * 1000,
          });
        } catch {
          // stored setting handles it too
        }
      }
      return {
        message: pickText(
          "Acceso verificado correctamente.",
          "Access verified successfully."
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
