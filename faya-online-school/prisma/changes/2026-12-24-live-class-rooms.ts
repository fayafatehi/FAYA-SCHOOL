/**
 * Gives upcoming and running classes on the public Jitsi service a new random
 * room when their old room name was made from the title. Changes the link only,
 * and is safe to run twice. Links already shared for those classes stop being
 * the right ones, so people should open the class from the portal.
 *
 * Run once on a database that already exists:
 *   npx tsx prisma/changes/2026-12-24-live-class-rooms.ts
 */
import { PrismaClient } from "@prisma/client"

import { isGuessableRoom, newJitsiRoomUrl } from "../../src/lib/live"

const db = new PrismaClient()

async function main() {
  const open = await db.liveSession.findMany({ where: { status: { in: ["SCHEDULED", "LIVE"] } }, select: { id: true, joinUrl: true } })
  const old = open.filter((s) => isGuessableRoom(s.joinUrl))
  await db.$transaction(old.map((s) => db.liveSession.update({ where: { id: s.id }, data: { joinUrl: newJitsiRoomUrl() } })))
  console.log(`${old.length} of ${open.length} open classes got a new room.`)
}

main()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(() => db.$disconnect())
