import type { Locale } from "@/lib/i18n/shared"
import type { Text } from "@/lib/site/content"

/** One piece of website text. A detail the school has not supplied yet gets a dashed label. */
export function Tx({ value, locale }: { value: Text; locale: Locale }) {
  return value.gap ? <span className="todo">{value[locale]}</span> : <>{value[locale]}</>
}
