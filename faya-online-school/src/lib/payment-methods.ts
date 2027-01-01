// One name for every way of payment, for screens and papers alike.
const LABELS: Record<string, { en: string; ar: string }> = {
  CASH: { en: "Cash", ar: "نقداً" },
  BANK_TRANSFER: { en: "Bank transfer", ar: "حوالة بنكية" },
  CARD: { en: "Card", ar: "بطاقة" },
  ONLINE: { en: "Online payment", ar: "دفع إلكتروني" },
  MANUAL: { en: "Office payment", ar: "دفع في المكتب" },
  WALLET: { en: "Mobile wallet", ar: "محفظة إلكترونية" },
  OTHER: { en: "Other", ar: "أخرى" },
}

export function paymentMethodLabel(method: string, locale: string, walletName?: string | null): string {
  const label = LABELS[method]?.[locale === "ar" ? "ar" : "en"] ?? method
  return walletName ? `${label}: ${walletName}` : label
}
