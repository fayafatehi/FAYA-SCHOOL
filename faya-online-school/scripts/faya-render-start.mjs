#!/usr/bin/env node
/**
 * Starts the built app on Render (see render.yaml in the repository's root).
 *
 * Render's free plan has no step between build and start, and the database is
 * out of reach during the build. So the tables are brought up to date here.
 * A sleeping site starts many times a day: the slow step runs only when
 * prisma/schema.prisma changed since the last time.
 *
 * "prisma db push" stops, and the site doesn't start, when a change would
 * lose data. Nothing here ever accepts that.
 */
import { spawn, spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import path from "node:path"
import { PrismaClient } from "@prisma/client"

const KEY = "deploy.schema"
const hash = createHash("sha256").update(readFileSync("prisma/schema.prisma")).digest("hex")

async function withDb(work) {
  const db = new PrismaClient({ log: [] })
  try {
    return await work(db)
  } finally {
    await db.$disconnect()
  }
}

async function upToDate() {
  try {
    return (await withDb((db) => db.setting.findUnique({ where: { key: KEY } })))?.value === hash
  } catch (e) {
    // P2021: no such table yet, so this is a new database. Anything else,
    // such as a database that is still waking up, is left to "db push".
    console.log(`The database has to be checked (${e.code ?? "no answer yet"}).`)
    return false
  }
}

if (await upToDate()) {
  console.log("The database tables are up to date.")
} else {
  const push = spawnSync(process.execPath, ["node_modules/prisma/build/index.js", "db", "push", "--skip-generate"], { stdio: "inherit" })
  if (push.status !== 0) {
    console.error("The database tables could not be updated, so the site doesn't start. Nothing was deleted.")
    process.exit(1)
  }
  await withDb((db) => db.setting.upsert({ where: { key: KEY }, create: { key: KEY, value: hash }, update: { value: hash } }))
}

// The QR codes on receipts and report cards lead to this address.
const appUrl = process.env.APP_URL || process.env.RENDER_EXTERNAL_URL
const server = spawn(process.execPath, [path.join(".next", "standalone", "server.js")], {
  stdio: "inherit",
  env: { ...process.env, NODE_ENV: "production", HOSTNAME: "0.0.0.0", ...(appUrl ? { APP_URL: appUrl } : {}) },
})
for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => server.kill(signal))
server.on("exit", (code) => process.exit(code ?? 0))
