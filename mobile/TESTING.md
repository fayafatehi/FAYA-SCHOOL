# Testing the FAYA mobile apps on a real phone (Windows + PowerShell)

Two Expo 58 apps: `mobile/parent-app` (FUT-01) and `mobile/student-app` (FUT-02).
They talk to the website's server (`faya-online-school`) over your Wi-Fi.
**Everything below uses the demo seed only — never point it at a real school.**

## 0. What you need

- Windows with Node.js **22.13+ (22 line), 24.3+ (24 line), or 26** (check: `node -v`).
- Node installed → npm comes with it (`npm -v`).
- The repo checked out (this folder's parent).
- Phone (Android and/or iPhone) on the **same Wi-Fi** as the PC.
- **Expo Go** from the stores — as of December 2026 the store version (58.0.5,
  released 22 Oct 2026) supports **SDK 58**, which is what these apps use.
  If the stores have moved to a newer SDK by the time you test, install the
  SDK-58 build of Expo Go instead: Android — the direct APK from
  <https://expo.dev/go> (choose SDK 58); iPhone — install with
  `npx eas-cli go --platform ios` (or ask for a development build).
  Expo Go supports only ONE SDK at a time — that is why the store version
  eventually stops opening older projects.

## 1. Start the server with demo data (PowerShell, once per session)

```powershell
cd faya-online-school

# first time only: create the database and the demo data
npm ci
npx prisma generate
npx prisma db push
npm run seed          # demo school: classes, students, invoices, homework, exams...

# every session: make sure demo logins are enabled, then start
$env:FAYA_DEMO_LOGINS = "1"
npm run dev
```

Leave this window running. You should see `Ready` on `http://localhost:3000`.

## 2. Find your computer's address (PowerShell)

Open a **second** PowerShell window:

```powershell
ipconfig
```

Under your active Wi-Fi adapter take the **IPv4 Address**, e.g. `192.168.1.42`.
The phone must reach `http://192.168.1.42:3000`.

Quick check from the phone's browser: open `http://192.168.1.42:3000` — the
FAYA login page must appear. If it does not, allow Node.js through the Windows
Firewall or run (as Administrator):

```powershell
New-NetFirewallRule -DisplayName "FAYA dev server" -Direction Inbound -LocalPort 3000 -Protocol TCP -Action Allow
```

## 3. Start each app on the phone

Third PowerShell window (parent app):

```powershell
cd mobile\parent-app
npm ci
$env:EXPO_PUBLIC_API_URL = "http://192.168.1.42:3000"   # your IPv4 from step 2
npx expo start
```

Fourth PowerShell window (student app):

```powershell
cd mobile\student-app
npm ci
$env:EXPO_PUBLIC_API_URL = "http://192.168.1.42:3000"
npx expo start
```

On the phone: open **Expo Go** → scan the QR code shown in the terminal
(Android: inside Expo Go; iPhone: scan with the Camera app).
Press `r` in a terminal to reload, `Ctrl+C` to stop.

The apps default to Arabic (RTL). Switch to English in Settings → Language
(and on the login screen).

## 4. Demo accounts (seed data — demo only)

| App | Email | Password |
| --- | --- | --- |
| Parent | `parent@faya.school` | `Faya@2026` |
| Student | `student@faya.school` | `Faya@2026` |

(The parent account has 5 linked children; the student account Omar Ali has
assignments, grades and exams. MFA is off for both.)

## 5. The checklist (press by press)

### 5.1 Sign in and out
1. Parent app → login screen → language pill → Arabic/English both look right.
2. Sign in `parent@faya.school` → Overview appears with children chips.
3. Settings tab → **Log out** → back on the login screen, no leftover data.

### 5.2 A second person on the same phone
1. Sign in as the parent → look at the Overview (name, balance).
2. Log out → sign in as the OTHER demo parent (ask the agent for one, or use
   the student account if the parent app refuses it — it should refuse:
   "not authorized" screen).
3. The Overview must show the NEW person's data only — never the first
   person's name, grades, fees or messages (M2). Kill the Wi-Fi on the phone
   before the second sign-in: you must see an error, not old data.

### 5.3 Two children (parent app)
1. Overview → pick child A → **Fees** quick action → note the outstanding total.
2. Back → pick child B → **Fees** again → the numbers change immediately and
   belong to child B (M2).
3. Absences: switch the months chips (1/3/6/12) — bars change.
4. The Fees total must equal the Overview balance for the same child
   (CANCELLED and DRAFT invoices are excluded from both — M6).

### 5.4 A homework file (student app)
1. Sign in as `student@faya.school` → Homework → open an upcoming assignment.
2. Write an answer, **Attach a file** (pick a small .txt/.pdf) → submit →
   success banner; the own-submission panel shows the attached file.
3. Change only the text → **Update submission** → the file is still shown (M5).
4. Remove file → submit with text only → the file is gone.

### 5.5 An exam with the connection off for one minute (student app)
1. Ask the agent (or a teacher account) to publish a practice exam for the
   student's class, or use a seeded published one.
2. Exams → open it → Start attempt.
3. Answer one question, then turn the phone's Wi-Fi **off** for one minute —
   keep answering; the save indicator shows an error and retries.
4. Turn Wi-Fi back on — saves resume. Hand in: all typed answers must arrive
   (grade screen or "awaiting grading").

### 5.6 Arabic and English
1. Every screen in both apps: switch the language in Settings and on the login
   screen; RTL mirrors the layout after an app restart (standard RN limit).
2. Fees statuses: Cancelled/مسودة invoices show their own words and never
   count in the totals (M6). No "SAR" anywhere — amounts are plain numbers.

### 5.7 Closing the app in the middle of an exam
1. Start an attempt, answer a few questions (wait for the "Saved" pill).
2. Force-close the app (swipe it away) and reopen it → Exams → Resume attempt:
   the answers typed AFTER the last server save are restored from the phone (M3).
3. Hand in → the result screen appears; a second hand-in attempt shows it as
   handed in (no error loop).

## 6. If something fails

- `Unable to connect` / red banner: server not running, wrong IP, or firewall.
- QR opens the wrong project: `expo start -c` to clear the Metro cache.
- "Project is incompatible": your Expo Go is not SDK 58 — see step 0.
- Anything else: write down the exact red text and which screen it was on.
