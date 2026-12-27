/**
 * M5: changing only the text of a homework submission must not drop the
 * handed-in file.
 *
 * Fails on the old code: the POST handler always wrote `fileUrl` from the
 * request — a text-only re-submit stored null and the previous file pointer
 * was lost (the file stayed on disk, unreachable).
 *
 * The multipart body is encoded by hand because jest's sandboxed Request and
 * FormData globals come from different undici copies (a Request built with a
 * sandboxed FormData body would be treated as text/plain). The route under
 * test is the real one: it parses the body with req.formData() exactly as in
 * production.
 */
import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { db } from "@/lib/prisma"
import { POST as submissionPOST } from "@/app/api/v1/assignments/[id]/submissions/route"

jest.setTimeout(120_000)

const DAY = new Date("2026-12-01T00:00:00")
const FUTURE = new Date(Date.now() + 30 * 86_400_000)

let publishedId: string
let studentUserId: string

type MultipartFields = {
  content?: string
  removeFile?: string
  file?: { name: string; content: string }
}

function buildMultipart(fields: MultipartFields): { body: string; boundary: string } {
  const boundary = "----fayam5" + Math.random().toString(36).slice(2, 10)
  const chunks: string[] = []
  if (fields.content !== undefined) {
    chunks.push(`--${boundary}\r\nContent-Disposition: form-data; name="content"\r\n\r\n${fields.content}\r\n`)
  }
  if (fields.removeFile !== undefined) {
    chunks.push(`--${boundary}\r\nContent-Disposition: form-data; name="removeFile"\r\n\r\n${fields.removeFile}\r\n`)
  }
  if (fields.file) {
    chunks.push(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${fields.file.name}"\r\nContent-Type: text/plain\r\n\r\n${fields.file.content}\r\n`,
    )
  }
  chunks.push(`--${boundary}--\r\n`)
  return { body: chunks.join(""), boundary }
}

async function submit(fields: MultipartFields): Promise<{ status: number; data: unknown }> {
  const { body, boundary } = buildMultipart(fields)
  const req = new Request(new URL("/x", "http://localhost:3000"), {
    method: "POST",
    headers: { "content-type": `multipart/form-data; boundary=${boundary}` },
    body,
  })
  const res = await submissionPOST(req, {
    params: Promise.resolve({ id: publishedId }) as Promise<never>,
  })
  const text = await res.text()
  return { status: res.status, data: text.startsWith("{") ? JSON.parse(text) : undefined }
}

beforeAll(async () => {
  createTestDatabase()
  const school = await db.school.create({ data: { name: "Keep school", nameAr: "مدرسة", code: "KP" } })
  const year = await db.academicYear.create({ data: { schoolId: school.id, name: "Y", nameAr: "Y", startDate: DAY, endDate: FUTURE, isActive: true } })
  const grade = await db.gradeLevel.create({ data: { schoolId: school.id, name: "G", nameAr: "G", level: 1 } })
  const room = await db.classRoom.create({ data: { schoolId: school.id, academicYearId: year.id, gradeLevelId: grade.id, name: "2B", nameAr: "2ب" } })
  const subject = await db.subject.create({ data: { schoolId: school.id, code: "M", name: "Maths", nameAr: "Maths" } })
  const teacherUserId = await signInAs("TEACHER")
  const employee = await db.employee.create({ data: { schoolId: school.id, userId: teacherUserId, employeeNo: "E-KP", fullName: "Teacher KP", position: "Teacher", hireDate: DAY, isTeacher: true } })
  studentUserId = await signInAs("STUDENT")
  const student = await db.student.create({
    data: { schoolId: school.id, userId: studentUserId, studentNo: "NO-KP", fullName: "Keep Student", gender: "MALE", dateOfBirth: DAY, currentClassRoomId: room.id },
  })
  await db.enrollment.create({ data: { studentId: student.id, classRoomId: room.id, academicYearId: year.id, status: "ACTIVE" } })
  const assignment = await db.assignment.create({
    data: { schoolId: school.id, classRoomId: room.id, subjectId: subject.id, teacherId: employee.id, title: "File keep homework", dueDate: FUTURE, status: "PUBLISHED" },
  })
  publishedId = assignment.id
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

function currentSubmission() {
  return db.submission.findFirst({ where: { assignmentId: publishedId } })
}

it("handing in text and a file stores both", async () => {
  await signInAs("STUDENT", studentUserId)
  const res = await submit({ content: "First version with a file", file: { name: "answer.txt", content: "my worked answer" } })
  expect(res.status).toBe(200)
  const sub = await currentSubmission()
  expect(sub?.content).toBe("First version with a file")
  expect(sub?.fileUrl).toBeTruthy()
})

it("changing only the text keeps the handed-in file", async () => {
  await signInAs("STUDENT", studentUserId)
  const before = await currentSubmission()
  const res = await submit({ content: "Second version, text only" })
  expect(res.status).toBe(200)
  const after = await currentSubmission()
  expect(after?.content).toBe("Second version, text only")
  expect(after?.fileUrl).toBe(before?.fileUrl)
  expect(after?.fileUrl).toBeTruthy()
})

it("empty text with a kept file is a valid submission", async () => {
  await signInAs("STUDENT", studentUserId)
  const res = await submit({})
  expect(res.status).toBe(200)
  const after = await currentSubmission()
  expect(after?.fileUrl).toBeTruthy()
})

it("removeFile=1 with text clears the pointer; with empty text it is refused and nothing changes", async () => {
  await signInAs("STUDENT", studentUserId)
  // Refused: empty text and the file being removed leaves nothing to submit.
  const refused = await submit({ removeFile: "1" })
  expect(refused.status).toBe(422)
  const unchanged = await currentSubmission()
  expect(unchanged?.fileUrl).toBeTruthy()

  // The student removes the file while keeping some text.
  const res = await submit({ content: "Text only from now on", removeFile: "1" })
  expect(res.status).toBe(200)
  const after = await currentSubmission()
  expect(after?.content).toBe("Text only from now on")
  expect(after?.fileUrl).toBeNull()
})

it("a new file replaces the pointer and the old file stays on disk", async () => {
  await signInAs("STUDENT", studentUserId)
  // The previous test removed the file — hand one in for THIS test first.
  await submit({ content: "Fourth version with its own file", file: { name: "third.txt", content: "own file" } })
  const before = await currentSubmission()
  expect(before?.fileUrl).toBeTruthy()
  const res = await submit({ content: "Third version with a new file", file: { name: "second.txt", content: "updated answer" } })
  expect(res.status).toBe(200)
  const after = await currentSubmission()
  expect(after?.fileUrl).toBeTruthy()
  expect(after?.fileUrl).not.toBe(before?.fileUrl)
  // The old file was never deleted from the disk.
  const fs = await import("node:fs")
  expect(fs.existsSync(before!.fileUrl!)).toBe(true)
  expect(fs.existsSync(after!.fileUrl!)).toBe(true)
})
