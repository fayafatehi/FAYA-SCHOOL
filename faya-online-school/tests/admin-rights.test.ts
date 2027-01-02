import { createTestDatabase, headersMock, removeTestDatabase, signInAs } from "./helpers/test-db"
jest.mock("next/headers", () => headersMock)

import { call } from "./helpers/school"
import { db } from "@/lib/prisma"
import { ROLE_PERMISSIONS } from "@/lib/rbac"
import { canGrantRole } from "@/lib/role-rules"
import { POST as createUser } from "@/app/api/v1/users/route"
import { DELETE as deleteUser, PUT as updateUser } from "@/app/api/v1/users/[id]/route"
import { PUT as updateRole } from "@/app/api/v1/roles/[id]/route"

// Nobody can raise their own rights, or anyone's above their own.

jest.setTimeout(60_000)

let superAdmin: string
let target: string

const put = (id: string, body: unknown) => call(updateUser, "/x", { method: "PUT", body, params: { id } })
const rolesOf = async (userId: string) =>
  (await db.userRole.findMany({ where: { userId }, include: { role: true } })).map((r) => r.role.key).sort()
const create = (roleKeys: string[]) =>
  call(createUser, "/x", { method: "POST", body: { email: `new-${Math.random()}@test.local`, password: "Long-enough-1", fullName: "New person", roleKeys } })

beforeAll(async () => {
  createTestDatabase()
  for (const key of Object.keys(ROLE_PERMISSIONS)) await db.role.create({ data: { key, name: key, nameAr: key } })
  superAdmin = await signInAs("SUPER_ADMIN")
  target = await signInAs("LIBRARIAN")
})

afterAll(async () => {
  await db.$disconnect()
  removeTestDatabase()
})

describe.each(["IT_SUPPORT", "SCHOOL_ADMIN"])("%s", (role) => {
  let me: string
  beforeEach(async () => {
    me = await signInAs(role)
  })

  it("cannot become or make a super administrator", async () => {
    expect((await put(me, { roleKeys: [role, "SUPER_ADMIN"] })).status).toBe(403)
    expect((await put(target, { roleKeys: ["SUPER_ADMIN"] })).status).toBe(403)
    expect((await create(["SUPER_ADMIN"])).status).toBe(403)
    expect(await rolesOf(me)).toEqual([role])
    expect(await rolesOf(target)).toEqual(["LIBRARIAN"])
  })

  it("cannot edit, reset or switch off a super administrator", async () => {
    const before = await db.user.findUniqueOrThrow({ where: { id: superAdmin } })
    for (const body of [{ password: "Another-pass-1" }, { fullName: "Changed" }, { isActive: false }, { roleKeys: ["PARENT"] }]) {
      expect((await put(superAdmin, body)).status).toBe(403)
    }
    expect((await call(deleteUser, "/x", { method: "DELETE", params: { id: superAdmin } })).status).toBe(403)
    expect(await db.user.findUniqueOrThrow({ where: { id: superAdmin } })).toEqual(before)
    expect(await rolesOf(superAdmin)).toEqual(["SUPER_ADMIN"])
  })

  it("cannot change their own roles, but can edit their own name", async () => {
    expect((await put(me, { roleKeys: ["PARENT"] })).status).toBe(403)
    expect((await put(me, { fullName: "My new name", roleKeys: [role] })).status).toBe(200)
    expect(await rolesOf(me)).toEqual([role])
  })
})

it("nobody hands out a permission they lack", async () => {
  await signInAs("IT_SUPPORT")
  expect((await create(["ACCOUNTANT"])).status).toBe(403)
  expect((await put(target, { roleKeys: ["LIBRARIAN", "PRINCIPAL"] })).status).toBe(403)
  expect((await create(["IT_SUPPORT"])).status).toBe(201)
  await signInAs("SCHOOL_ADMIN")
  expect((await create(["ACCOUNTANT", "PARENT"])).status).toBe(201)
  // U5: the grant table — SCHOOL_ADMIN now grants ACADEMIC_MANAGER.
  expect(canGrantRole(["SCHOOL_ADMIN"], "ACADEMIC_MANAGER")).toBe(true)
  expect(canGrantRole(["SUPER_ADMIN"], "SUPER_ADMIN")).toBe(true)
})

it("an account keeps a stronger role it already has when something else is edited", async () => {
  const principal = await signInAs("PRINCIPAL")
  await signInAs("IT_SUPPORT")
  expect((await put(principal, { fullName: "Renamed", roleKeys: ["PRINCIPAL"] })).status).toBe(200)
  expect(await rolesOf(principal)).toEqual(["PRINCIPAL"])
})

it("a super administrator can manage others but not their own roles", async () => {
  await signInAs("SUPER_ADMIN", superAdmin)
  expect((await put(target, { roleKeys: ["LIBRARIAN", "SCHOOL_ADMIN"] })).status).toBe(200)
  expect(await rolesOf(target)).toEqual(["LIBRARIAN", "SCHOOL_ADMIN"])
  expect((await put(superAdmin, { roleKeys: ["PARENT"] })).status).toBe(403)
  const role = await db.role.findUniqueOrThrow({ where: { key: "LIBRARIAN" } })
  // S4d: role permissions come from the code (rbac.ts) — even a super
  // administrator gets 409 from the roles screen now; the user/role
  // management above is untouched.
  expect((await call(updateRole, "/x", { method: "PUT", body: { permissionKeys: [] }, params: { id: role.id } })).status).toBe(409)
})
