// Invitations: a one-time link that staff copy and hand to a student, a
// guardian or an employee. Using it makes their login and links it to their
// record. A guardian sees nothing until staff approve the link. Nothing is ever
// sent from here.
import { searchNameOnly } from "@/lib/name-search"
import { createHash, randomBytes } from "node:crypto"
import type { Prisma } from "@prisma/client"

import { hashPassword } from "@/lib/auth/password"
import type { SessionPayload } from "@/lib/auth/session"
import { db } from "@/lib/prisma"
import { hasPermission } from "@/lib/rbac"
import { canGrantRole, SUPER_ADMIN } from "@/lib/role-rules"

export const INVITATION_DAYS = 7
export const INVITATION_KINDS = ["STUDENT", "GUARDIAN", "EMPLOYEE"] as const
export type InvitationKind = (typeof INVITATION_KINDS)[number]

/** Roles that come from the record itself, or that no link may give. */
const NOT_FOR_STAFF = ["STUDENT", "PARENT", "TEACHER", SUPER_ADMIN]

const NEEDS: Record<InvitationKind, string[]> = {
  STUDENT: ["students:update"],
  GUARDIAN: ["guardians:manage"],
  EMPLOYEE: ["staff:update", "users:create"],
}

export class InvitationError extends Error {
  constructor(public code: string, message: string, public status: number) {
    super(message)
  }
}

export function canInvite(perms: string[], kind: InvitationKind): boolean {
  return NEEDS[kind].every((p) => hasPermission(perms, p))
}

/** Roles the actor may give an employee who does not teach. */
export function staffRolesToGive<T extends { key: string }>(actorRoles: string[], roles: T[]): T[] {
  return roles.filter((r) => !NOT_FOR_STAFF.includes(r.key) && canGrantRole(actorRoles, r.key))
}

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex")

const RECORDS = {
  student: { select: { id: true, userId: true, fullName: true, fullNameAr: true, status: true } },
  guardian: {
    select: {
      id: true, userId: true, fullName: true, fullNameAr: true, email: true,
      students: { select: { id: true, studentId: true, student: { select: { fullName: true, fullNameAr: true } } } },
    },
  },
  employee: { select: { id: true, userId: true, fullName: true, fullNameAr: true, email: true, status: true, isTeacher: true } },
} satisfies Prisma.InvitationInclude

type WithRecords = Prisma.InvitationGetPayload<{ include: typeof RECORDS }>

function personOf(inv: Pick<WithRecords, "student" | "guardian" | "employee">) {
  const person = inv.student ?? inv.guardian ?? inv.employee
  if (!person) throw new InvitationError("NOT_FOUND", "This record no longer exists", 404)
  return { ...person, email: "email" in person ? person.email : null }
}

/** Refuses a record that already has a login or whose person has left. */
function checkRecord(inv: Pick<WithRecords, "student" | "guardian" | "employee">) {
  const person = personOf(inv)
  if (person.userId) throw new InvitationError("ALREADY_LINKED", "This person already has a login", 409)
  const left = ("status" in person && person.status !== "ACTIVE" && person.status !== "ON_LEAVE") || (inv.guardian && inv.guardian.students.length === 0)
  if (left) throw new InvitationError("NOT_ACTIVE", "This person is no longer active at the school", 409)
  return person
}

export async function createInvitation(session: SessionPayload, input: { kind: InvitationKind; recordId: string; roleKey?: string }) {
  if (!canInvite(session.perms, input.kind)) throw new InvitationError("FORBIDDEN", "Insufficient permissions", 403)
  const where = { id: input.recordId }
  const records = {
    student: input.kind === "STUDENT" ? await db.student.findUnique({ where, ...RECORDS.student }) : null,
    guardian: input.kind === "GUARDIAN" ? await db.guardian.findUnique({ where, ...RECORDS.guardian }) : null,
    employee: input.kind === "EMPLOYEE" ? await db.employee.findUnique({ where, ...RECORDS.employee }) : null,
  }
  checkRecord(records)

  let roleKey = input.kind === "STUDENT" ? "STUDENT" : input.kind === "GUARDIAN" ? "PARENT" : "TEACHER"
  if (records.employee && !records.employee.isTeacher) {
    const asked = await db.role.findUnique({ where: { key: input.roleKey ?? "" }, select: { key: true } })
    if (!asked || staffRolesToGive(session.roles, [asked]).length === 0) {
      throw new InvitationError("ROLE_NOT_ALLOWED", "Choose a role that can do no more than your own", 403)
    }
    roleKey = asked.key
  }

  const record = { studentId: records.student?.id, guardianId: records.guardian?.id, employeeId: records.employee?.id }
  const token = randomBytes(32).toString("base64url")
  const expiresAt = new Date(Date.now() + INVITATION_DAYS * 24 * 60 * 60_000)
  const created = await db.$transaction(async (tx) => {
    if (await tx.invitation.findFirst({ where: { ...record, status: "AWAITING_APPROVAL" } })) {
      throw new InvitationError("AWAITING_APPROVAL", "Someone already used a link for this person. Approve or decline it first", 409)
    }
    // Only the newest link works.
    await tx.invitation.updateMany({ where: { ...record, status: "PENDING" }, data: { status: "REVOKED", decidedById: session.sub, decidedAt: new Date() } })
    return tx.invitation.create({ data: { kind: input.kind, ...record, roleKey, tokenHash: hashToken(token), expiresAt, createdById: session.sub } })
  })
  return { id: created.id, token, expiresAt }
}

/** What the person who opened the link may see, or null when the link does not work. */
export async function openInvitation(token: string) {
  const inv = await db.invitation.findUnique({ where: { tokenHash: hashToken(token) }, include: RECORDS })
  if (!inv || inv.status !== "PENDING" || inv.expiresAt <= new Date()) return null
  const person = personOf(inv)
  if (person.userId) return null
  return { kind: inv.kind as InvitationKind, fullName: person.fullName, fullNameAr: person.fullNameAr, email: person.email, createdById: inv.createdById }
}

/** Uses the link, either to make a new login or for the login the person already has. */
export async function acceptInvitation(token: string, how: { email: string; password: string; locale: string } | { userId: string }) {
  const passwordHash = "password" in how ? await hashPassword(how.password) : ""
  return db.$transaction(async (tx) => {
    const tokenHash = hashToken(token)
    // Claims the link first, so it works once even when it is sent twice.
    const claimed = await tx.invitation.updateMany({ where: { tokenHash, status: "PENDING", expiresAt: { gt: new Date() } }, data: { status: "DONE", acceptedAt: new Date() } })
    if (claimed.count !== 1) throw new InvitationError("LINK_NOT_VALID", "This link was already used or is out of date. Ask the school for a new one", 410)
    const inv = await tx.invitation.findUniqueOrThrow({ where: { tokenHash }, include: RECORDS })
    const person = checkRecord(inv)
    const inviter = await tx.user.findUnique({ where: { id: inv.createdById }, select: { isActive: true } })
    if (!inviter?.isActive) throw new InvitationError("LINK_NOT_VALID", "This link was already used or is out of date. Ask the school for a new one", 410)
    const role = await tx.role.findUniqueOrThrow({ where: { key: inv.roleKey } })

    const madeLogin = "password" in how
    let userId: string
    if (madeLogin) {
      if (await tx.user.findUnique({ where: { email: how.email } })) {
        throw new InvitationError("EMAIL_IN_USE", "This email already has a login. Sign in with it, or use another email", 409)
      }
      const user = await tx.user.create({
        data: { email: how.email, passwordHash, ...searchNameOnly({ fullName: person.fullName, fullNameAr: person.fullNameAr }), locale: how.locale, roles: { create: { roleId: role.id } } },
      })
      userId = user.id
    } else {
      userId = how.userId
      if (userId === inv.createdById) throw new InvitationError("OWN_INVITATION", "You made this link, so someone else has to use it", 403)
      if (inv.kind === "STUDENT") throw new InvitationError("NEW_LOGIN_ONLY", "A student needs a login of their own", 409)
      if (inv.employeeId && (await tx.employee.findUnique({ where: { userId } }))) {
        throw new InvitationError("LOGIN_TAKEN", "This login already belongs to another employee", 409)
      }
      // A parent gets the role once staff approve.
      if (inv.kind === "EMPLOYEE") await giveRole(tx, userId, role.id)
    }

    const status = inv.kind === "GUARDIAN" ? "AWAITING_APPROVAL" : "DONE"
    await tx.invitation.update({ where: { id: inv.id }, data: { status, acceptedById: userId, madeLogin } })
    if (inv.studentId) await tx.student.update({ where: { id: inv.studentId }, data: { userId } })
    if (inv.employeeId) await tx.employee.update({ where: { id: inv.employeeId }, data: { userId } })
    if (inv.guardianId && (await tx.invitation.count({ where: { guardianId: inv.guardianId, status } })) > 1) {
      throw new InvitationError("AWAITING_APPROVAL", "Another login already waits for this person", 409)
    }
    const waiting = status === "AWAITING_APPROVAL"
    await tx.notification.create({
      data: {
        userId: inv.createdById,
        title: waiting ? "A parent link needs your approval" : "An invitation was used",
        titleAr: waiting ? "ربط ولي أمر بانتظار موافقتك" : "تم استخدام دعوة",
        body: waiting ? `${person.fullName} made a login. Check who they are, then approve the link.` : `${person.fullName} now has a login.`,
        bodyAr: waiting ? `أنشأ ${person.fullNameAr ?? person.fullName} حساباً. تأكد من هويته ثم وافق على الربط.` : `أصبح لدى ${person.fullNameAr ?? person.fullName} حساب دخول.`,
        link: "/admin/invitations",
      },
    })
    return { id: inv.id, userId, waiting }
  })
}

async function giveRole(tx: Prisma.TransactionClient, userId: string, roleId: string) {
  await tx.userRole.upsert({ where: { userId_roleId: { userId, roleId } }, update: {}, create: { userId, roleId } })
}

/** Staff decision on a link: withdraw an unused one, or approve or decline a parent. */
export async function decideInvitation(session: SessionPayload, id: string, action: "REVOKE" | "APPROVE" | "DECLINE") {
  return db.$transaction(async (tx) => {
    const inv = await tx.invitation.findUnique({ where: { id }, include: RECORDS })
    if (!inv || !canInvite(session.perms, inv.kind as InvitationKind)) throw new InvitationError("NOT_FOUND", "Invitation not found", 404)
    const [from, to] = action === "REVOKE" ? ["PENDING", "REVOKED"] : ["AWAITING_APPROVAL", action === "APPROVE" ? "DONE" : "DECLINED"]
    const changed = await tx.invitation.updateMany({ where: { id, status: from }, data: { status: to, decidedById: session.sub, decidedAt: new Date() } })
    if (changed.count !== 1) throw new InvitationError("ALREADY_DECIDED", "Someone already dealt with this invitation", 409)
    if (action === "REVOKE") return { id, status: to }

    const userId = inv.acceptedById ?? ""
    if (userId === session.sub) throw new InvitationError("OWN_INVITATION", "Someone else has to approve your own link", 403)
    const user = await tx.user.findUnique({ where: { id: userId }, include: { guardian: true, roles: { include: { role: true } } } })

    if (action === "APPROVE") {
      const guardian = checkRecord(inv)
      if (!user?.isActive) throw new InvitationError("LOGIN_NOT_ACTIVE", "This login is no longer active", 409)
      if (!user.guardian) {
        await tx.guardian.update({ where: { id: guardian.id }, data: { userId } })
      } else {
        // The same parent, listed once per child: their login keeps one profile, which gets this child too.
        const has = await tx.studentGuardian.findMany({ where: { guardianId: user.guardian.id }, select: { studentId: true } })
        for (const link of inv.guardian!.students) {
          if (!has.some((h) => h.studentId === link.studentId)) await tx.studentGuardian.update({ where: { id: link.id }, data: { guardianId: user.guardian.id } })
        }
      }
      await giveRole(tx, userId, (await tx.role.findUniqueOrThrow({ where: { key: "PARENT" } })).id)
    } else if (user && inv.madeLogin && !user.guardian && user.roles.every((r) => r.role.key === "PARENT")) {
      // The login was made for this link alone.
      await tx.user.update({ where: { id: userId }, data: { isActive: false } })
    }
    if (user) {
      const yes = action === "APPROVE"
      await tx.notification.create({
        data: {
          userId,
          title: yes ? "The school approved your link" : "The school did not approve your link",
          titleAr: yes ? "وافقت المدرسة على الربط" : "لم توافق المدرسة على الربط",
          body: yes ? "You can now see your child in the portal. Sign out and in again if you don't." : "Contact the school if you think this is a mistake.",
          bodyAr: yes ? "يمكنك الآن متابعة طفلك في البوابة. إن لم يظهر، سجّل الخروج ثم ادخل من جديد." : "تواصل مع المدرسة إن كنت ترى أن هذا خطأ.",
          type: yes ? "INFO" : "WARNING",
          link: "/portal",
        },
      })
    }
    return { id, status: to }
  })
}

/** Unused links and parents waiting for approval, for the kinds this person may manage. */
export async function listOpenInvitations(perms: string[]) {
  const kinds = INVITATION_KINDS.filter((k) => canInvite(perms, k))
  const rows = await db.invitation.findMany({
    where: { kind: { in: kinds }, status: { in: ["PENDING", "AWAITING_APPROVAL"] } },
    include: RECORDS,
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
    take: 200,
  })
  const ids = rows.flatMap((r) => [r.createdById, r.acceptedById ?? ""]).filter(Boolean)
  const users = await db.user.findMany({
    where: { id: { in: ids } },
    select: { id: true, fullName: true, email: true, guardian: { select: { students: { select: { student: { select: { fullName: true, fullNameAr: true } } } } } } },
  })
  const byId = new Map(users.map((u) => [u.id, u]))
  return rows.map((r) => {
    const person = personOf(r)
    const by = r.acceptedById ? byId.get(r.acceptedById) : undefined
    return {
      id: r.id,
      kind: r.kind as InvitationKind,
      status: r.status as "PENDING" | "AWAITING_APPROVAL",
      expired: r.status === "PENDING" && r.expiresAt <= new Date(),
      expiresAt: r.expiresAt,
      fullName: person.fullName,
      fullNameAr: person.fullNameAr,
      children: r.guardian?.students.map((s) => s.student) ?? [],
      invitedBy: byId.get(r.createdById)?.fullName ?? null,
      login: by ? { fullName: by.fullName, email: by.email, isNew: r.madeLogin, children: by.guardian?.students.map((s) => s.student) ?? [] } : null,
    }
  })
}
