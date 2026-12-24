/**
 * Freezes every report card that was published before versions were stored:
 * the card gets its present state as version 1, and a newest version without
 * subject lines gets them. After this, later grade changes no longer show on a
 * published card. Changes no grade and no card, and is safe to run twice.
 *
 * Run once on a database that already exists, after the report card SQL files
 * and npx prisma generate, and before anyone enters more grades:
 *   npx tsx prisma/changes/2026-12-24-freeze-published-cards.ts
 */
import { db } from "../../src/lib/prisma"
import { ensurePublishedSnapshot } from "../../src/lib/report-cards"

export async function freezePublishedCards(): Promise<{ frozen: number; published: number }> {
  const cards = await db.reportCard.findMany({ where: { publishedAt: { not: null } } })
  let frozen = 0
  for (const card of cards) {
    if (await ensurePublishedSnapshot(card)) frozen++
  }
  return { frozen, published: cards.length }
}

if (require.main === module) {
  freezePublishedCards()
    .then(({ frozen, published }) => console.log(`${frozen} of ${published} published report cards were frozen now.`))
    .catch((e) => {
      console.error(e)
      process.exitCode = 1
    })
    .finally(() => db.$disconnect())
}
