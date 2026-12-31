import { createTestDatabase, headersMock, removeTestDatabase, signInAs, signOut } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { db } from "@/lib/prisma"
import { call, createSchool, OTHER } from "./helpers/school"
import { gateWhatsappRecipients } from "@/lib/consents"
import { GET as consentsGET, POST as answerPOST } from "@/app/api/v1/consents/route"
import { POST as paperPOST } from "@/app/api/v1/consents/paper/route"
import { GET as studentConsentsGET } from "@/app/api/v1/consents/[studentId]/route"
import { GET as listGET } from "@/app/api/v1/consents/list/route"
import { GET as exportGET } from "@/app/api/v1/consents/export/route"
import { PUT as textsPUT, GET as textsGET } from "@/app/api/v1/consents/texts/route"
import { POST as previewPOST } from "@/app/api/v1/notify/broadcast/preview/route"

// K2 (plan v3) — consents:
//  - the parent answers through the portal, a student never answers, a
//    blocked guardian cannot answer, another family's child is refused
//  - two guardians who differ: NO wins; a blocked guardian's answers stop
//    counting; not answered counts as no
//  - changing a text makes a new version and the old answers stop counting
//  - only guardians:manage enters a paper answer (a teacher cannot), and the
//    row records the paper channel and who entered it
//  - the WhatsApp preview leaves out exactly the guardians who did not say
//    yes, and says how many and why

jest.setTimeout(120_000)


let adminId = "", teacherId = "", admissionId = "", parentUserId = "", parent2UserId = "", studentUserId = ""
let studentId = "", student2Id = ""

beforeAll(async () => {
  createTestDatabase()
  const s = await createSchool()
  studentId = s.own.studentId
  studentUserId = s.own.studentUserId
  student2Id = s.other.studentId

  adminId = await signInAs("SCHOOL_ADMIN")
  teacherId = await signInAs("TEACHER")
  admissionId = await signInAs("ADMISSION_OFFICER")
  parentUserId = s.own.parentUserId
  parent2UserId = s.other.parentUserId
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

describe("answering through the portal", () => {
  test("the parent answers for their child and about themselves", async () => {
    await signInAs("PARENT", parentUserId)
    const child = await call(answerPOST, "/api/v1/consents", { method: "POST", body: { kind: "PHOTOS_PUBLIC", value: "YES", studentId } })
    expect(child.status).toBe(201)
    const self = await call(answerPOST, "/api/v1/consents", { method: "POST", body: { kind: "WHATSAPP", value: "YES" } })
    expect(self.status).toBe(201)
    // A guardian kind cannot carry a child.
    const wrong = await call(answerPOST, "/api/v1/consents", { method: "POST", body: { kind: "WHATSAPP", value: "NO", studentId } })
    expect(wrong.status).toBe(422)
  })

  test("another family's child is refused", async () => {
    await signInAs("PARENT", parentUserId)
    const res = await call(answerPOST, "/api/v1/consents", { method: "POST", body: { kind: "PHOTOS_PUBLIC", value: "YES", studentId: student2Id } })
    expect(res.status).toBe(422)
  })

  test("a student cannot answer", async () => {
    await signInAs("STUDENT")
    const res = await call(answerPOST, "/api/v1/consents", { method: "POST", body: { kind: "WHATSAPP", value: "YES" } })
    expect(res.status).toBe(403)
    const read = await call(consentsGET, "/api/v1/consents")
    expect(read.status).toBe(403)
  })

  test("an unauthenticated caller is refused", async () => {
    signOut()
    expect((await call(answerPOST, "/api/v1/consents", { method: "POST", body: { kind: "WHATSAPP", value: "YES" } })).status).toBe(401)
    expect((await call(consentsGET, "/api/v1/consents")).status).toBe(401)
  })
})

describe("the effective decision", () => {
  test("two guardians who differ: NO wins", async () => {
    // The OWN family's parent already answered YES on PHOTOS_PUBLIC. The
    // OTHER family's parent is linked as a second guardian of the same child
    // and says NO — the effective value becomes NO with "disagreed".
    const otherGuardian = await db.guardian.findFirstOrThrow({ where: { userId: parent2UserId } })
    await db.studentGuardian.create({ data: { studentId, guardianId: otherGuardian.id, isPrimary: false } })
    await db.consentAnswer.create({
      data: { schoolId: "s", kind: "PHOTOS_PUBLIC", subjectKind: "CHILD", studentId, guardianId: otherGuardian.id, guardianUserId: parent2UserId, value: "NO", textVersion: 1, channel: "PORTAL" },
    })

    await signInAs("SCHOOL_ADMIN", adminId)
    const view = await call(studentConsentsGET, "/api/v1/consents/x", { params: { studentId } })
    expect(view.status).toBe(200)
    const photos = view.data.kinds.find((k: { key: string }) => k.key === "PHOTOS_PUBLIC")
    expect(photos.value).toBe("NO")
    expect(photos.decided).toBe("disagreed")
  })

  test("a blocked guardian's answer stops counting", async () => {
    // Block the second guardian's link: their NO disappears, the family's
    // answer returns to the remaining guardian's YES.
    const otherGuardian = await db.guardian.findFirstOrThrow({ where: { userId: parent2UserId } })
    await db.studentGuardian.updateMany({ where: { guardianId: otherGuardian.id, studentId }, data: { accessBlocked: true } })
    await signInAs("SCHOOL_ADMIN", adminId)
    const view = await call(studentConsentsGET, "/api/v1/consents/x", { params: { studentId } })
    const photos = view.data.kinds.find((k: { key: string }) => k.key === "PHOTOS_PUBLIC")
    expect(photos.value).toBe("YES")
    expect(photos.decided).toBe("answered")
    // And the blocked guardian cannot answer anywhere now.
    await signInAs("PARENT", parent2UserId)
    const refused = await call(answerPOST, "/api/v1/consents", { method: "POST", body: { kind: "WHATSAPP", value: "YES" } })
    expect(refused.status).toBe(403)
  })

  test("not answered counts as no", async () => {
    await signInAs("SCHOOL_ADMIN", adminId)
    const view = await call(studentConsentsGET, "/api/v1/consents/x", { params: { studentId } })
    const recording = view.data.kinds.find((k: { key: string }) => k.key === "LIVE_RECORDING")
    expect(recording.value).toBe("NO")
    expect(recording.decided).toBe("unanswered")
  })

  test("a staff member who is only a teacher reads nothing, an administrator reads the student's state", async () => {
    await signInAs("TEACHER", teacherId)
    // A teacher without classes of their own sees nothing of this student.
    const teacherView = await call(studentConsentsGET, "/api/v1/consents/x", { params: { studentId } })
    expect(teacherView.status).toBe(404)
    // A parent reads only their own children through /api/v1/consents — the
    // sweep checks every GET route; here the direct refusal on another child:
    await signInAs("PARENT", parentUserId)
    expect((await call(studentConsentsGET, "/api/v1/consents/x", { params: { studentId: student2Id } })).status).toBe(404)
    // L1.5: a parent gets the FAMILY scope — their own children only.
    const parentList = await call(listGET, "/api/v1/consents/list")
    expect(parentList.status).toBe(200)
    const listedIds = parentList.data.classes.map((c: { studentId: string }) => c.studentId)
    expect(listedIds).not.toContain(student2Id)
    expect((await call(exportGET, "/api/v1/consents/export")).status).toBe(200)
    // L1.5: the accountant holds students:read but not guardians:manage —
    // refused.
    await signInAs("ACCOUNTANT")
    expect((await call(listGET, "/api/v1/consents/list")).status).toBe(403)
    expect((await call(exportGET, "/api/v1/consents/export")).status).toBe(403)
    await signInAs("SCHOOL_ADMIN", adminId)
    expect((await call(listGET, "/api/v1/consents/list")).status).toBe(200)
    const csv = await call(exportGET, "/api/v1/consents/export")
    expect(csv.status).toBe(200)
    expect(csv.text).toContain("Student")
  })
})

describe("paper entry", () => {
  test("a teacher without guardians:manage is refused; guardians:manage records with the paper mark", async () => {
    await signInAs("TEACHER", teacherId)
    const refused = await call(paperPOST, "/api/v1/consents/paper", { method: "POST", body: { kind: "LIVE_RECORDING", value: "YES", studentId } })
    expect(refused.status).toBe(403)

    await signInAs("ADMISSION_OFFICER", admissionId)
    const ownGuardian = await db.guardian.findFirstOrThrow({ where: { students: { some: { studentId } } }, select: { id: true } })
    const ok = await call(paperPOST, "/api/v1/consents/paper", { method: "POST", body: { kind: "LIVE_RECORDING", value: "YES", studentId, guardianId: ownGuardian.id } })
    expect(ok.status).toBe(201)
    const row = await db.consentAnswer.findFirstOrThrow({ where: { kind: "LIVE_RECORDING", studentId } })
    expect(row.channel).toBe("PAPER")
    expect(row.enteredById).toBeTruthy()
    // The effective value flips to YES for the family.
    await signInAs("SCHOOL_ADMIN", adminId)
    const view = await call(studentConsentsGET, "/api/v1/consents/x", { params: { studentId } })
    expect(view.data.kinds.find((k: { key: string }) => k.key === "LIVE_RECORDING").value).toBe("YES")
  })
})

describe("changing the text", () => {
  test("a new version makes the old answers stop counting", async () => {
    await signInAs("PARENT", parentUserId)
    const before = await call(consentsGET, "/api/v1/consents")
    const photosBefore = before.data.kinds.find((k: { key: string }) => k.key === "PHOTOS_PUBLIC")
    expect(photosBefore.perChild.find((p: { studentId: string }) => p.studentId === studentId).value).toBe("YES")

    await signInAs("SCHOOL_ADMIN", adminId)
    const put = await call(textsPUT, "/api/v1/consents/texts", {
      method: "PUT",
      body: { kind: "PHOTOS_PUBLIC", textEn: "The school may publish photos of my child in public media, after telling me where.", textAr: "تسمح للمدرسة بنشر صور طفلي في وسائل الإعلام العامة بعد إخباري بمكان النشر." },
    })
    expect(put.status).toBe(201)
    expect(put.data.version).toBe(2)

    await signInAs("PARENT", parentUserId)
    const after = await call(consentsGET, "/api/v1/consents")
    const photosAfter = after.data.kinds.find((k: { key: string }) => k.key === "PHOTOS_PUBLIC")
    expect(photosAfter.version).toBe(2)
    expect(photosAfter.perChild.find((p: { studentId: string }) => p.studentId === studentId).value).toBeNull()

    // And the effective state counts as not answered = NO.
    await signInAs("SCHOOL_ADMIN", adminId)
    const view = await call(studentConsentsGET, "/api/v1/consents/x", { params: { studentId } })
    expect(view.data.kinds.find((k: { key: string }) => k.key === "PHOTOS_PUBLIC").value).toBe("NO")
    // The texts endpoint lists the newest version (settings:read).
    const texts = await call(textsGET, "/api/v1/consents/texts")
    expect(texts.data.kinds.find((k: { key: string }) => k.key === "PHOTOS_PUBLIC").version).toBe(2)
  })
})

describe("the WhatsApp gate", () => {
  test("the broadcast preview leaves out exactly the guardians who did not say yes", async () => {
    await signInAs("SCHOOL_ADMIN", adminId)
    const preview = await call(previewPOST, "/api/v1/notify/broadcast/preview", {
      method: "POST",
      body: { audience: "ALL_PARENTS", messageEn: "Test message body.", messageAr: "نص رسالة تجريبية.", channels: ["WHATSAPP", "SMS"] },
    })
    expect(preview.status).toBe(200)
    // Both fixture guardians exist; only the one who said YES counts.
    expect(preview.data.perChannel.WHATSAPP).toBe(1)
    expect(preview.data.whatsappLeftOut.NO_CONSENT).toBe(1)
    // SMS stays as it is: both guardians.
    expect(preview.data.perChannel.SMS).toBe(2)
  })
})

describe("L1 review findings", () => {
  test("an accountant gets 403 on the consents list; a teacher sees only their pupils (L1.5)", async () => {
    // The accountant holds students:read but NOT guardians:manage and is not
    // the principal — refused.
    const accountant = await signInAs("ACCOUNTANT")
    const refused = await call(listGET, "/api/v1/consents/list")
    expect(refused.status).toBe(403)
    void accountant
    // A teacher with no classes sees an empty pupil list, not an error and
    // not the whole school.
    const teacher = await signInAs("TEACHER")
    const teacherList = await call(listGET, "/api/v1/consents/list")
    expect(teacherList.status).toBe(200)
    expect(teacherList.data.classes).toEqual([])
  })

  test("a student reading their own state sees no guardian names or ids (L1.5)", async () => {
    await signInAs("STUDENT", studentUserId)
    const res = await call(studentConsentsGET, "/api/v1/consents/x", { params: { studentId } })
    expect(res.status).toBe(200)
    expect(res.data.kinds.length).toBeGreaterThan(0)
    // The self view carries no guardian rows at all.
    expect(res.data.guardians).toEqual([])
    expect(JSON.stringify(res.data)).not.toContain(parentUserId)
  })

  test("a WHATSAPP paper answer without a guardian answers 422, never 500 (L1.6)", async () => {
    await signInAs("SCHOOL_ADMIN", adminId)
    const res = await call(paperPOST, "/api/v1/consents/paper", {
      method: "POST",
      body: { kind: "WHATSAPP", value: "YES", studentId },
    })
    expect(res.status).toBe(422)
    expect(res.error?.message).toContain("guardian")
  })

  test("an accountless guardian's paper answer is found by the WhatsApp gate (L1.6)", async () => {
    // A guardian with NO user account, linked to the child, consents on paper.
    const noAccount = await db.guardian.create({ data: { fullName: "Paper Guardian", phone: "+967700000007" } })
    await db.studentGuardian.create({ data: { studentId, guardianId: noAccount.id, isPrimary: false } })
    await signInAs("SCHOOL_ADMIN", adminId)
    const res = await call(paperPOST, "/api/v1/consents/paper", {
      method: "POST",
      body: { kind: "WHATSAPP", value: "YES", studentId, guardianId: noAccount.id },
    })
    expect(res.status).toBe(201)
    const row = await db.consentAnswer.findFirstOrThrow({ where: { guardianId: noAccount.id, kind: "WHATSAPP" } })
    expect(row.guardianUserId).toBeNull()
    // The gate finds the paper answer by the guardian's id.
    const outcome = await gateWhatsappRecipients([{ userId: null, guardianId: noAccount.id, phone: "+967700000007" }])
    expect(outcome.allowed).toHaveLength(1)
  })
})

describe("fixtures and family words", () => {
  test("the sweep's other-family word never crosses into a consent answer", async () => {
    await signInAs("PARENT", parentUserId)
    const res = await call(consentsGET, "/api/v1/consents")
    expect(JSON.stringify(res.data)).not.toContain(OTHER)
  })
})
