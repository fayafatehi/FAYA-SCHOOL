import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { mkdir, rm, writeFile } from "node:fs/promises"
import path from "node:path"

import { call } from "./helpers/school"
import { db } from "@/lib/prisma"
import { GET as fileGET } from "@/app/api/v1/assignments/[id]/submissions/[studentId]/file/route"

// Fix task 4 as real database tests (review finding R7): the protected
// homework-file download runs with `npm test` against a throwaway database.
// A teacher of the class opens the student's submitted file; the student
// themselves and strangers are refused; only submission-written names inside
// .data/uploads can be opened.

jest.setTimeout(120_000)

const DAY = new Date("2026-12-01T00:00:00")
const UPLOAD_ROOT = path.join(process.cwd(), ".data", "uploads")

let assignmentId: string
let ownStudentId: string
let ownStudentUserId: string
let strangerStudentId: string
let strangerStudentUserId: string
let classTeacherId: string
let outsideTeacherId: string
const fileName = "sub-999-test-homework.txt"
const fileBody = "FAYA homework file for the npm test"

beforeAll(async () => {
  createTestDatabase()
  const school = await db.school.create({ data: { name: "File school", nameAr: "File school", code: "F" } })
  const year = await db.academicYear.create({ data: { schoolId: school.id, name: "Y", nameAr: "Y", startDate: DAY, endDate: DAY, isActive: true } })
  const grade = await db.gradeLevel.create({ data: { schoolId: school.id, name: "G", nameAr: "G", level: 1 } })
  const room = await db.classRoom.create({ data: { schoolId: school.id, academicYearId: year.id, gradeLevelId: grade.id, name: "1A", nameAr: "1A" } })
  const otherRoom = await db.classRoom.create({ data: { schoolId: school.id, academicYearId: year.id, gradeLevelId: grade.id, name: "1B", nameAr: "1B" } })
  const subject = await db.subject.create({ data: { schoolId: school.id, code: "M", name: "Maths", nameAr: "Maths" } })

  const mkTeacher = async (no: string) => {
    const userId = await signInAs("TEACHER")
    return db.employee.create({ data: { schoolId: school.id, userId, employeeNo: no, fullName: `T${no}`, position: "Teacher", hireDate: DAY, isTeacher: true } })
  }
  const classTeacher = await mkTeacher("EC")
  const outside = await mkTeacher("EO")
  classTeacherId = classTeacher.userId!
  outsideTeacherId = outside.userId!
  // The class teacher teaches the room's subject (grading access follows
  // homeroom or classSubjects).
  await db.classSubject.create({ data: { classRoomId: room.id, subjectId: subject.id, teacherId: classTeacher.id } })

  // One student in the class (the submitter), one in another class.
  const mkStudent = async (no: string, classRoom: { id: string }) => {
    const userId = await signInAs("STUDENT")
    const student = await db.student.create({
      data: { schoolId: school.id, userId, studentNo: no, fullName: `Student ${no}`, gender: "FEMALE", dateOfBirth: DAY, currentClassRoomId: classRoom.id },
    })
    return { student, userId }
  }
  const own = await mkStudent("NO-OWN", room)
  const stranger = await mkStudent("NO-STR", otherRoom)
  ownStudentId = own.student.id
  ownStudentUserId = own.userId
  strangerStudentId = stranger.student.id
  strangerStudentUserId = stranger.userId

  const assignment = await db.assignment.create({
    data: { schoolId: school.id, classRoomId: room.id, subjectId: subject.id, teacherId: classTeacher.id, title: "File homework", dueDate: DAY, status: "PUBLISHED" },
  })
  assignmentId = assignment.id

  // The submission flow writes .data/uploads/sub-*.ext; simulate exactly that.
  await mkdir(UPLOAD_ROOT, { recursive: true })
  await writeFile(path.join(UPLOAD_ROOT, fileName), fileBody, "utf8")
  await db.submission.create({
    data: { assignmentId, studentId: ownStudentId, content: "See attached", fileUrl: path.join(".data", "uploads", fileName), submittedAt: DAY, status: "SUBMITTED" },
  })
})

afterAll(async () => {
  await db.$disconnect()
  await rm(path.join(UPLOAD_ROOT, fileName), { force: true })
  removeTestDatabase()
})

const open = (studentId: string) => call(fileGET, "/x", { params: { id: assignmentId, studentId } })

it("the class teacher opens the student's homework file", async () => {
  await signInAs("TEACHER", classTeacherId)
  const res = await open(ownStudentId)
  expect(res.status).toBe(200)
  expect(res.text).toBe(fileBody)
})

it("the student cannot open the download route themselves", async () => {
  await signInAs("STUDENT", ownStudentUserId)
  expect((await open(ownStudentId)).status).toBe(403)
})

it("a stranger student is refused too", async () => {
  await signInAs("STUDENT", strangerStudentUserId)
  expect((await open(strangerStudentId)).status).toBe(403)
})

it("a teacher of another class is refused", async () => {
  await signInAs("TEACHER", outsideTeacherId)
  expect((await open(ownStudentId)).status).toBe(403)
})

it("a submission without a file answers 404", async () => {
  await signInAs("TEACHER", classTeacherId)
  await db.submission.update({ where: { assignmentId_studentId: { assignmentId, studentId: ownStudentId } }, data: { fileUrl: null } })
  expect((await open(ownStudentId)).status).toBe(404)
  await db.submission.update({ where: { assignmentId_studentId: { assignmentId, studentId: ownStudentId } }, data: { fileUrl: path.join(".data", "uploads", fileName) } })
})

it("a tampered file reference is refused", async () => {
  await signInAs("TEACHER", classTeacherId)
  await db.submission.update({ where: { assignmentId_studentId: { assignmentId, studentId: ownStudentId } }, data: { fileUrl: ".data/uploads/../../.env" } })
  expect((await open(ownStudentId)).status).toBe(403)
  await db.submission.update({ where: { assignmentId_studentId: { assignmentId, studentId: ownStudentId } }, data: { fileUrl: path.join(".data", "uploads", fileName) } })
})
