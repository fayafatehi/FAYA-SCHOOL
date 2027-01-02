# Messages — connecting the school to Resend and Meta (U3)

Everything the school sends goes through ONE queue (the outbox). Two real
providers can be switched on next to the built-in simulation:

| Channel | Provider | What it needs (environment variables only) |
|---|---|---|
| EMAIL | `resend` | `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET` |
| WHATSAPP | `meta` | `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_API_VERSION` |

A provider can be chosen on the integrations screen only when its variables
are set — the screen says exactly which one is missing. The keys live in the
environment only; they are never saved in the database and never printed.
The screen shows "set" or the missing names.

## Resend (e-mail)

1. Open an account with Resend and create an API key → put it in
   `RESEND_API_KEY`.
2. Create a webhook secret (Resend shows it as `whsec_…`) → put the whole
   value in `RESEND_WEBHOOK_SECRET`.
3. Enter the result address in Resend's dashboard: the app exposes
   `POST /api/v1/notify/webhooks/resend`. Resend signs it with the svix
   scheme; the app checks `svix-id`, `svix-timestamp` and `svix-signature`
   against `RESEND_WEBHOOK_SECRET` and refuses anything older than five
   minutes or with a wrong signature.
4. The sender address is set on the integrations screen (per channel).

E-mail is used ONLY for broadcasts, exam reminders and event reminders. No
invitations, no passwords and no sign-in codes go by mail.

Every e-mail carries the header `Idempotency-Key` = the day plus the
delivery id — a repeat within 24 hours sends nothing twice.

## Meta (WhatsApp)

1. In Meta's Business tools: a WhatsApp Business account, a phone number,
   and a system user token → `WHATSAPP_TOKEN` and `WHATSAPP_PHONE_NUMBER_ID`.
2. The app secret → `WHATSAPP_APP_SECRET`; the verify token the school
   invents → `WHATSAPP_VERIFY_TOKEN`; the API version (e.g. `v22.0`) →
   `WHATSAPP_API_VERSION`.
3. Enter the result address in Meta's webhook settings: the app exposes
   `POST /api/v1/notify/webhooks/meta` (and the GET verification with
   `WHATSAPP_VERIFY_TOKEN`). Meta signs every delivery with
   `X-Hub-Signature-256`; the app checks it against `WHATSAPP_APP_SECRET`
   and refuses anything else.

### Only approved templates

A school that writes first may only send templates Meta approved. The app
refuses free text over WhatsApp — every message goes as one of SIX templates,
in Arabic and English, with a fixed order of values:

| Template | Values in order |
|---|---|
| absence | 1 = the child's short name, 2 = the school phone |
| correction "present" | 1 = the child's short name, 2 = the school phone |
| correction "late" | 1 = the child's short name, 2 = the school phone |
| fee due | 1 = the guardian's name, 2 = the school phone |
| fee overdue | 1 = the guardian's name, 2 = the school phone |
| general | 1 = the recipient's name, 2 = the school phone |

The integrations screen shows the EXACT text to copy into Meta's template
form for each template and language. After Meta approves one, the school
enters Meta's approved name for that language on the same screen. Without an
approved name for that language the message fails with
`TEMPLATE_MISSING:<kind>:<language>` — the delivery history says which one.
Nothing ever falls back to free text.

No class, no amount of money, no absence reason and nothing about health
leaves the school by WhatsApp. The child is named as short as it can safely
be (the Arabic first name when filled, otherwise the full name — never cut
at a space).

### How to see that it works

- The integrations screen shows, per provider, "environment variables are
  set" or the missing names.
- **Send me a test** on a channel sends only to the signed-in person's own
  address or phone, and the delivery history shows it as QUEUED → SENT.
- The delivery history (status, channel, day filters, counts on top) shows
  every message with its status; the recipient is masked to its last three
  digits (e-mail: the first letter and the domain).
- A WhatsApp message that Meta took but never answered stays UNKNOWN until
  Meta's status webhook settles it (the delivery id rides along in
  `biz_opaque_callback_data`, so even a late result finds its row).
- A parent who answers only `STOP`, `إيقاف`, `ايقاف` or `توقف` on WhatsApp
  turns their WhatsApp consent OFF for every guardian with that phone.
  Nobody reads replies there — every template says so, with the school's
  phone.
