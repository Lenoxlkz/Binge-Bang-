import { PLUGIN_NAME, SOCIAL_REPO, pickText } from "./constants.js";

export const SHARE_SHEET_KEY = "share_sheet";
export const SHARE_FORM_KEY = "share_form";

export function buildDefaultShareText(titleItem, lang) {
  if (titleItem && titleItem.title) {
    return pickText(
      `Estoy viendo «${titleItem.title}» en BingeBang`,
      `I am watching "${titleItem.title}" on BingeBang`,
      lang
    ).slice(0, 500);
  }
  return pickText(
    "Explorando películas y series 4K en BingeBang",
    "Browsing 4K movies and series on BingeBang",
    lang
  );
}

export function buildShareSheet({ titleItem = null, currentText = "", attachTitle = true, lang } = {}) {
  const defaultText = currentText || buildDefaultShareText(titleItem, lang);
  const children = [
    {
      type: "Form",
      key: SHARE_FORM_KEY,
      onSubmit: { event: "sendShare" },
      children: [
        {
          type: "TextField",
          key: "share_text",
          labelText: "Mensaje",
          labelTextEn: "Message",
          hintText: "Escribe algo para compartir en tu muro...",
          hintTextEn: "Write something to share on your wall...",
          multiline: true,
          maxLength: 500,
          required: true,
          value: defaultText,
        },
        ...(titleItem && titleItem.tmdbId
          ? [
              {
                type: "Switch",
                key: "share_attach_title",
                labelText: `Adjuntar título (${titleItem.title})`,
                labelTextEn: `Attach title (${titleItem.title})`,
                value: attachTitle !== false,
              },
            ]
          : []),
        {
          type: "Text",
          text: "Se enviará como borrador a Kino Social para que lo revises antes de publicar.",
          textEn: "Sent as a draft to Kino Social so you can review it before posting.",
          style: "caption",
          color: "muted",
        },
        {
          type: "Spacer",
          height: 16,
        },
        {
          type: "ElevatedButton",
          labelText: "Enviar borrador",
          labelTextEn: "Send draft",
          icon: "share",
          submit: true,
        },
      ],
    },
  ];

  return {
    type: "BottomSheet",
    key: SHARE_SHEET_KEY,
    title: "Compartir en Kino Social",
    titleEn: "Share to Kino Social",
    children,
  };
}

export async function handleSendShare({ state, value, titleItem, installed, lang }) {
  await Promise.resolve();

  if (typeof kino?.plugins?.call !== "function") {
    return {
      ui: [{ close: SHARE_SHEET_KEY }],
      toast: {
        text: pickText(
          "Actualiza la aplicación para usar Kino Social.",
          "Update your app to use Kino Social.",
          lang
        ),
        role: "warning",
      },
    };
  }

  const inputs = { ...(state?.inputs || {}), ...(value || {}) };
  const text = String(inputs.share_text || buildDefaultShareText(titleItem, lang)).trim().slice(0, 500);
  const attach = inputs.share_attach_title !== false;

  const payload = {
    text,
    from: PLUGIN_NAME,
  };
  if (attach && titleItem && titleItem.tmdbId) {
    payload.title = {
      kind: titleItem.kind === "series" ? "series" : "movie",
      tmdb: Number(titleItem.tmdbId),
    };
  }

  try {
    await kino.plugins.call("social", "share", payload);
    return {
      ui: [{ close: SHARE_SHEET_KEY }],
      toast: {
        text: pickText(
          "Borrador guardado en Kino Social para tu revisión.",
          "Draft saved in Kino Social for your review.",
          lang
        ),
        role: "success",
      },
    };
  } catch (err) {
    const code = err?.code || "";
    if (code === "provider_missing") {
      if (installed?.[SOCIAL_REPO] !== true) {
        return {
          ui: [{ close: SHARE_SHEET_KEY }],
          go: { installPlugin: { repo: SOCIAL_REPO } },
        };
      }
      return {
        ui: [{ close: SHARE_SHEET_KEY }],
        toast: {
          text: pickText(
            "Kino Social está desactivado o falta configurarlo en Ajustes.",
            "Kino Social is disabled or needs setup in Settings.",
            lang
          ),
          role: "warning",
        },
      };
    }

    if (code === "not_declared") {
      return {
        ui: [{ close: SHARE_SHEET_KEY }],
        toast: {
          text: pickText(
            "Actualiza Kino Social a la versión 0.9.7 o superior para compartir.",
            "Update Kino Social to version 0.9.7 or newer to share.",
            lang
          ),
          role: "warning",
        },
      };
    }

    return {
      ui: [{ close: SHARE_SHEET_KEY }],
      toast: {
        text: pickText(
          "No se pudo enviar a Kino Social. Inténtalo de nuevo.",
          "Could not send to Kino Social. Please try again.",
          lang
        ),
        role: "error",
      },
    };
  }
}
