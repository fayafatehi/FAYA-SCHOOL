# FAYA design system

FAYA is an online school in Arabic and English. This system covers the school app (students, parents, teachers and staff) and the public website.

## Principles

- **Arabic first.** Design and test each screen in Arabic, right to left, then in English.
- **Phone first.** Many families share one phone. Start at 360px wide.
- **Say if it is saved.** Connections drop, so every form and list shows what is saved and what is waiting.
- **Children's data is private.** Show the least that a task needs, and no names or photos in public.

## Words

Write like a calm school secretary: short sentences, plain verbs, sentence case. Say "you" to the reader and "the school" for FAYA. No exclamation marks and no emoji.

| Instead of | Write | Arabic |
| --- | --- | --- |
| Submission successful! | Homework sent | تم إرسال الواجب |
| Invalid input | Enter an email like name@example.com. | اكتب بريدًا مثل name@example.com. |
| Oops, something went wrong | Payment did not go through. Nothing was charged. | لم تكتمل عملية الدفع. لم يُخصم أي مبلغ. |

Arabic is written, not translated word for word, and a native speaker reviews it. Address the reader in the singular masculine, as the app does now, and prefer wording without gender where it reads naturally.

## Colour

`teal` leads and `saffron` points. A screen has large calm areas of `background` and `card`, teal for structure, and saffron on one thing.

- Saffron always carries `ink` text. Saffron text on white is too faint to read (1.9:1), so use it only on teal.
- `destructive` is for deleting and for errors. Overdue or absent uses the softer `danger-soft` pair.
- Every status has a word and an icon as well as a colour.
- Text pairs named in the token notes were calculated at 4.5:1 or better in both themes, and field edges, focus rings and chart colours at 3:1 or better.

`input` borders and red text in dark mode have their own, stronger values so that they stay readable. Use the tokens and they come right by themselves.

## Type

Alexandria for headings, labels and buttons. IBM Plex Sans Arabic for everything people read. Both cover Arabic and Latin, so mixed lines match.

- Arabic needs more height: 1.8 for body text and 1.4 for headings, against 1.6 and 1.2 in English.
- Never letter-space Arabic and never set it in italics. For emphasis use weight.
- 14px is the smallest size in either script.
- Lines stay under 65 characters.

## Layout and direction

- Use the spacing tokens only. `space-5` inside cards, `space-6` around the page.
- Write CSS with start and end, never left and right, so one stylesheet serves both directions.
- Mirror arrows and menus. Do not mirror phone numbers, email addresses, clocks, play buttons, chart time axes, the logo or the window drawings.
- Cards are flat with a `border`. `shadow-menu` is for things that float.
- `radius-control` for things you press, `radius-card` for things that hold others.

## The arch

The arch is the FAYA shape. It is a window with the light on: a home where a child is learning. Use it for the logo, the three school stages, empty screens and the drawings. Do not use it for buttons, cards or fields.

## Logo

The mark is the letter A as a lit window. Use the bilingual logo where there is room, and otherwise the one in the page's language.

- Keep clear space around it equal to the width of the lit window.
- Smallest sizes: bilingual 32px tall, one language 28px tall, tile 16px.
- On teal or photos use the "on dark" files. For stamps and single-colour print use the one-colour files, where the window is left open.
- Do not recolour it, tilt it, outline it or retype the name in another font.

The Arabic name is فايا.

## Icons

24px grid, 1.75 stroke, round ends, no fill. Sixteen come from the FAYA template. Six are new: `live-class`, `audio-only`, `download`, `offline`, `check` and `close`. An icon beside a word is decoration and hidden from screen readers. An icon alone needs a label.

## Movement

Only to show what changed, 150 milliseconds or less, and none when the device asks for reduced motion.

## Keyboard and touch

- Focus is a solid 3px `ring` with a 3px gap. On teal it is `saffron`.
- Anything you tap is at least `control-height` tall.

## Where things are

| What | Where |
| --- | --- |
| Colours, radii, fonts, light and dark | `src/app/globals.css` |
| Font files and their licences | `src/app/fonts.css`, `src/app/fonts/` |
| Icons | `src/components/brand/icons.tsx` (`FayaIcon`) |
| Logo | `src/components/brand/logo.tsx`, files in `public/brand/logo/` |
| Browser and phone icons | `src/app/favicon.ico`, `icon.png`, `apple-icon.png`, `manifest.ts` |
| Buttons, fields, badges, tabs, tables | `src/components/ui/` |
| Public website: words | `src/lib/site/content.ts` |
| Public website: layout and styles | `src/components/site/` |

Status colours come in soft pairs: `bg-success-soft text-success-text`, and the same for `warning`, `danger` and `info`.

## Before the public website opens to families

1. Replace every `gap(...)` in `src/lib/site/content.ts` with `t(...)` and the real detail. Until then it shows as a dashed label.
2. Compare the safety, recording and privacy statements with what the system does.
3. Have a native Arabic reader check the text.
4. Remove the draft notice in `src/components/site/site-shell.tsx` and the `robots` line in `src/lib/site/metadata.ts`.
