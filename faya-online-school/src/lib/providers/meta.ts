// U3 point 3: WhatsApp through Meta.
//   POST https://graph.facebook.com/<version>/<phone number id>/messages,
//   Authorization: Bearer, JSON with messaging_product "whatsapp",
//   recipient_type "individual", to, type "template", template { name,
//   language { code }, components [{ type "body", parameters [{ type
//   "text", text }] }] }, and biz_opaque_callback_data with the id of the
//   delivery. Answer messages[0].id.
//   (Sources: developers.facebook.com — WhatsApp Business Phone Number >
//   Message API, and the Messages status webhook reference. Read 2027-01-02.)
import { callProvider, type ProviderAnswer } from "@/lib/outbox"
import { providerEnvValue, whatsappApiVersion } from "./config"

export interface MetaTemplateSend {
  deliveryId: string
  to: string // international form, +967…
  templateName: string
  languageCode: string // "en_US" | "ar"
  values: string[] // the fixed order of the template's values
}

/** The language code Meta expects for the school's two languages. */
export function metaLanguageCode(lang: "en" | "ar"): string {
  return lang === "ar" ? "ar" : "en_US"
}

export function metaSendMessageBody(params: MetaTemplateSend): Record<string, unknown> {
  return {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: params.to,
    type: "template",
    template: {
      name: params.templateName,
      language: { code: params.languageCode },
      components: [
        {
          type: "body",
          parameters: params.values.map((v) => ({ type: "text", text: v })),
        },
      ],
    },
    // The delivery id rides along and comes back in the status webhook, so
    // an UNKNOWN row settles even when Meta's own message id arrived late.
    biz_opaque_callback_data: params.deliveryId,
  }
}

export async function sendViaMeta(params: MetaTemplateSend): Promise<ProviderAnswer> {
  const token = providerEnvValue("meta", "WHATSAPP_TOKEN")
  const phoneNumberId = providerEnvValue("meta", "WHATSAPP_PHONE_NUMBER_ID")
  if (!token || !phoneNumberId) return { kind: "failed", code: "META_CONFIG_MISSING" }

  const url = `https://graph.facebook.com/${whatsappApiVersion()}/${phoneNumberId}/messages`
  return callProvider(url, { Authorization: `Bearer ${token}` }, metaSendMessageBody(params), 8000)
}
