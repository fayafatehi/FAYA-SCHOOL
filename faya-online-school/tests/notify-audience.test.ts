// Notification center audience helpers: localized broadcast variables,
// recipient locale fallbacks and per-channel contact resolution.
import {
  audienceLocaleFallback,
  broadcastVars,
  contactForChannel,
  pickRecipientLocale,
  type BroadcastRecipient,
} from "@/lib/notify-audience"

describe("broadcastVars", () => {
  it("localizes to the Arabic name for ar recipients", () => {
    const vars = broadcastVars({ fullName: "Ahmed Hassan", fullNameAr: "أحمد حسن", locale: "ar" })
    expect(vars.studentName).toBe("أحمد حسن")
  })

  it("localizes to the English name for en recipients", () => {
    const vars = broadcastVars({ fullName: "Ahmed Hassan", fullNameAr: "أحمد حسن", locale: "en" })
    expect(vars.studentName).toBe("Ahmed Hassan")
  })

  it("falls back to the English name when the Arabic name is missing", () => {
    expect(broadcastVars({ fullName: "Ahmed", fullNameAr: null, locale: "ar" }).studentName).toBe("Ahmed")
    expect(broadcastVars({ fullName: "Ahmed", fullNameAr: "", locale: "ar" }).studentName).toBe("Ahmed")
  })

  it("falls back to the Arabic name when the English name is missing", () => {
    expect(broadcastVars({ fullName: null, fullNameAr: "أحمد", locale: "en" }).studentName).toBe("أحمد")
  })

  it("returns an empty studentName when no names are known", () => {
    expect(broadcastVars({ fullName: null, fullNameAr: null, locale: "ar" }).studentName).toBe("")
    expect(broadcastVars({ locale: "en" }).studentName).toBe("")
  })

  it("trims whitespace and exposes both raw names", () => {
    const vars = broadcastVars({ fullName: "  Ahmed  ", fullNameAr: " أحمد ", locale: "en" })
    expect(vars.studentName).toBe("Ahmed")
    expect(vars.fullName).toBe("Ahmed")
    expect(vars.fullNameAr).toBe("أحمد")
  })
})

describe("pickRecipientLocale", () => {
  it("honors an explicit linked-user locale", () => {
    expect(pickRecipientLocale("ar", "en")).toBe("ar")
    expect(pickRecipientLocale("en", "ar")).toBe("en")
  })

  it("falls back to the audience default for unknown or missing locales", () => {
    expect(pickRecipientLocale(null, "ar")).toBe("ar")
    expect(pickRecipientLocale(undefined, "en")).toBe("en")
    expect(pickRecipientLocale("fr", "en")).toBe("en")
  })

  it("defaults Arabic for parents and English for staff/students", () => {
    expect(audienceLocaleFallback("ALL_PARENTS")).toBe("ar")
    expect(audienceLocaleFallback("ALL_STAFF")).toBe("en")
    expect(audienceLocaleFallback("ALL_STUDENTS")).toBe("en")
    expect(audienceLocaleFallback("CLASS")).toBe("en")
  })
})

describe("contactForChannel", () => {
  const recipient: BroadcastRecipient = {
    userId: "u1",
    name: "Ahmed",
    nameAr: "أحمد",
    email: "ahmed@example.com",
    phone: "+201234567890",
    locale: "ar",
  }

  it("maps channels to the right contact field", () => {
    expect(contactForChannel(recipient, "EMAIL")).toBe("ahmed@example.com")
    expect(contactForChannel(recipient, "SMS")).toBe("+201234567890")
    expect(contactForChannel(recipient, "WHATSAPP")).toBe("+201234567890")
    expect(contactForChannel(recipient, "IN_APP")).toBe("u1")
    expect(contactForChannel(recipient, "PUSH")).toBe("u1")
  })

  it("returns null (skip) when the contact is missing", () => {
    const minimal: BroadcastRecipient = { userId: null, name: "X", nameAr: null, email: null, phone: null, locale: "en" }
    expect(contactForChannel(minimal, "EMAIL")).toBeNull()
    expect(contactForChannel(minimal, "SMS")).toBeNull()
    expect(contactForChannel(minimal, "WHATSAPP")).toBeNull()
    expect(contactForChannel(minimal, "IN_APP")).toBeNull()
    expect(contactForChannel(minimal, "PUSH")).toBeNull()
  })
})
