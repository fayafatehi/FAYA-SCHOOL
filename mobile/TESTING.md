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

The server refuses to start without a database address and a sign-in secret,
and it must NEVER use your real database. Set all three in that PowerShell
window only — variables set with `$env:` die with the window, so your
`.env` file is left alone:

**Every time** you open a new window for the server:

```powershell
cd faya-online-school

# the demo database, in a folder OUTSIDE the repo:
New-Item -ItemType Directory -Force "$env:USERPROFILE\FAYA-demo-data" | Out-Null
$env:DATABASE_URL = "file:$($env:USERPROFILE -replace '\\','/')/FAYA-demo-data/dev.db"

# a NEW random secret for this window (48 random bytes, base64):
$b = New-Object byte[] 48; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
$env:AUTH_SECRET = [Convert]::ToBase64String($b)

$env:FAYA_DEMO_LOGINS = "1"
```

**The first time only**, in that same window, make the demo school. The line
checks the address first and stops if the window doesn't point at the demo
folder, because without it the command would use the database in your `.env`:

```powershell
npm ci
npx prisma generate
if ($env:DATABASE_URL -like "*/FAYA-demo-data/*") { npx prisma db push; npm run seed } else { Write-Host "STOP: this window does not use the demo database. Run the lines above first." }
```

If `prisma db push` ever warns about losing data, stop: a new demo database
has nothing to lose, so it would mean that you are on another one.

**Then start the server:**

```powershell
npm run dev
```

Leave this window running. You should see `Ready` on `http://localhost:3000`.
The seed never runs twice: on a database that already has a school or users
it changes nothing and says so.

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

## 4b. One more parent with a child, a second student in the same class, and an open exam

Make them on the website with the seeded staff logins (these steps were run
on the demo server while writing this guide). Every password you type here
is your own choice — write it down, the checklist below uses the new people.

**A second student in Omar's class + a guardian with a login (as the
administrator, `admin@faya.school`):**
1. Sign in on `http://localhost:3000` → **Admin** → **Students** →
   **New student**. Name (EN + AR), date of birth, gender, class
   **Grade 4 - A** (Omar Ali's class), and the guardian's name + phone at the
   bottom — the guardian row is created with the student. Save: the student
   gets a number like `FAYA-STU-0042`.
2. Still in **Students**, open the new student's page. At the top next to
   the name press **Invite** — that link signs the STUDENT up (their own
   login, no approval needed). Copy the link from the dialog.
3. In the guardian list on the same page press **Invite** next to the
   guardian — that link makes the PARENT login. Copy this link too.
4. Open each link in a private browser window: type an email, a password,
   pick a language, submit. The student login is ready at once; the parent
   link answers "waiting for approval".
5. Back as the administrator → **Admin** → **Invitations** → the
   **Parents waiting** card → **Approve**. Now the new parent sees only
   their own child (Overview shows the child's name, balance, fees — never
   Omar Ali's figures).

**An open exam for that class (as a login that may manage exams):** the
demo administrator's and the demo teacher's roles can only READ exams —
creating and opening one needs **Academic Manager** or the platform owner,
so sign in as `superadmin@faya.school`:
1. **Admin** → **LMS & Examinations** → **Exams** → **New exam**.
2. Class **Grade 4 - A**, a subject of that class (e.g. Arabic), type
   **PRACTICE**, today's date, duration 30, attempts 3, and tick a few
   questions from the question bank. Save — the exam starts as **SCHEDULED**
   (planned, students cannot start yet).
3. Open the exam's row → press **Reopen** — the status becomes
   **PUBLISHED** and the exam is open for attempts. ("Publish" on that page
   means something else: it publishes the RESULTS after grading and closes
   the exam.)
4. Check on the spot: the new student and Omar Ali both see the exam in
   their student apps; the new parent never does.

## 5. The checklist (press by press)

### 5.1 Sign in and out
1. Parent app → login screen → language pill → Arabic/English both look right.
2. Sign in `parent@faya.school` → Overview appears with children chips.
3. Settings tab → **Log out** → back on the login screen, no leftover data.

### 5.2 A second person on the same phone
1. Sign in as the parent → look at the Overview (name, balance).
2. Log out → sign in as the OTHER parent you made in step 4b (or use the
   student account if the parent app refuses it — it should refuse:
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
1. Open the practice exam you made in step 4b (or the seeded
   "Arabic Online Quiz", which is already published).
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

### 5.8 Change an answer, leave the exam, come back (N1)
1. Start an attempt, choose answer A on one question, wait for "Saved".
2. Change it to B, wait for "Saved" again → press **Back** out of the exam.
3. Open the exam again → the screen shows **B** — never A. Hand in → the
   grading shows B reached the server.
4. Same with a typed answer: type text, see "Saved", leave, come back —
   the text is still there.
5. Press **Back** out of the exam. On the WEBSITE, change that saved answer
   to C, then open the exam on the phone again → it shows **C**. (While the
   exam stays open on the phone, it doesn't show changes from the website.)
6. Leave the exam open on the phone. On the WEBSITE, answer another
   question. Change one answer on the phone, wait for "Saved", leave and
   open the exam again → both answers are there.

### 5.9 Two students, one phone, the same exam (N1)
1. Student one (Omar Ali) starts the exam from step 4b, answers one or two
   questions, then Signs out from **Settings** (the exam screen may be
   closed or open — both must be safe).
2. Student two (the second student from step 4b) signs in on the SAME phone
   and opens the SAME exam → it starts EMPTY. Nothing of student one is
   visible anywhere.
3. Student two answers and hands in → only student two's answers arrive.
4. Sign back in as student one → resume → the exam shows student one's own
   answers (or an empty attempt of their own — never the other student's).

### 5.10 The session ends while Meetings is open (N2)
1. Parent app → **Meetings** (appointments) → wait for the list to load.
2. End every session: in the server's window press `Ctrl+C`, run the two
   lines that make a new `AUTH_SECRET` (step 1) and `npm run dev` again.
   (Signing out on the website does not end the session on the phone.)
3. Touch the app again → it must go to the sign-in screen by itself, with
   NO red error and NO crash (the "Rendered fewer hooks than expected"
   crash of M4 is repaired). Do the same on Fees and Absences.
4. Sign in again → the app works normally, no leftover data.

## 6. If something fails

- `Unable to connect` / red banner: server not running, wrong IP, or firewall.
- QR opens the wrong project: `expo start -c` to clear the Metro cache.
- "Project is incompatible": your Expo Go is not SDK 58 — see step 0.
- Under the app icons you always read "Expo Go" — that is normal in Expo Go.
  The real names ("FAYA Parent" / "FAYA Student", in Arabic on an Arabic
  phone: "فايا ولي الأمر" / "فايا الطالب") appear only on an installed
  build (Android APK from `expo run:android` / EAS; iPhone via Xcode or
  EAS), because Expo Go shows its own name for every project.
- Anything else: write down the exact red text and which screen it was on.
