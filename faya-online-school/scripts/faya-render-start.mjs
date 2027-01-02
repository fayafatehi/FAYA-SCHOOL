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
 *
 * With FAYA_DEMO_SCHOOL=1 an EMPTY database gets the invented demo school, with
 * the private password in FAYA_DEMO_PASSWORD. When that variable is changed
 * later, the next start gives the demo users the new one. Nothing else of a
 * school that is there is touched, whatever the settings say.
 */
import { spawn, spawnSync } from "node:child_process"
import { createHash, createHmac } from "node:crypto"
import { readFileSync } from "node:fs"
import path from "node:path"
import { PrismaClient } from "@prisma/client"

const KEY = "deploy.schema"
// Scripts that fill a new column for people who were there before it. Each one
// runs once on a database, and is safe to run again.
const FILL = ["prisma/changes/2027-01-02-search-names.ts"]
const DEMO = process.env.FAYA_DEMO_SCHOOL === "1"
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

/** Runs one of the project's TypeScript files. True when it went well. */
function run(file) {
  return spawnSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", file], { stdio: "inherit", env: { ...process.env, NODE_ENV: "production" } }).status === 0
}

/** Brings the demo users' password in line with FAYA_DEMO_PASSWORD, once for
 *  each new value, so a password changed on the site itself stays. What is kept
 *  to compare can't be turned back into the password without AUTH_SECRET. */
async function demoPasswordInStep(seededNow) {
  const key = "deploy.demo.password"
  const value = createHmac("sha256", process.env.AUTH_SECRET ?? "").update((process.env.FAYA_DEMO_PASSWORD ?? "").trim()).digest("hex")
  if ((await withDb((db) => db.setting.findUnique({ where: { key } })))?.value === value) return
  // A refused password doesn't stop the site: the one from before still works.
  if (!seededNow && !run("prisma/demo-password.ts")) return console.error("The demo users keep the password they had.")
  await withDb((db) => db.setting.upsert({ where: { key }, create: { key, value }, update: { value } }))
}

const isEmpty = await withDb(async (db) => (await db.school.count()) === 0 && (await db.user.count()) === 0)
if (!isEmpty) {
  for (const file of FILL) {
    const key = `deploy.fill.${path.basename(file, ".ts")}`
    if (await withDb((db) => db.setting.findUnique({ where: { key } }))) continue
    // The site works without it, so a failure is tried again at the next start.
    if (run(file)) await withDb((db) => db.setting.upsert({ where: { key }, create: { key, value: "done" }, update: {} }))
    else console.error(`${file} did not finish. It runs again at the next start.`)
  }
  if (DEMO) console.log("This database has a school already, so the demo school is not added.")
  if (DEMO) await demoPasswordInStep(false)
} else if (DEMO) {
  console.log("The database is empty: adding the invented demo school.")
  if (!run("prisma/seed.ts")) {
    console.error("The demo school could not be added, so the site doesn't start. Nothing of it was saved.")
    process.exit(1)
  }
  await demoPasswordInStep(true)
}

// The QR codes on receipts and report cards lead to this address.
const appUrl = process.env.APP_URL || process.env.RENDER_EXTERNAL_URL
const server = spawn(process.execPath, [path.join(".next", "standalone", "server.js")], {
  stdio: "inherit",
  env: { ...process.env, NODE_ENV: "production", HOSTNAME: "0.0.0.0", ...(appUrl ? { APP_URL: appUrl } : {}) },
})
for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => server.kill(signal))
server.on("exit", (code) => process.exit(code ?? 0))
