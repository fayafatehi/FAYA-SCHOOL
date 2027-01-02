// The five kinds of the import, in the order a school needs them, and the
// permission each one asks for (also for taking it back).
export const IMPORT_PERMISSIONS = {
  classes: "classes:manage",
  fees: "finance:manage",
  staff: "staff:create",
  students: "students:create",
  guardians: "guardians:manage",
} as const

export type ImportKind = keyof typeof IMPORT_PERMISSIONS
export const IMPORT_KINDS = Object.keys(IMPORT_PERMISSIONS) as ImportKind[]
export const isImportKind = (v: string): v is ImportKind => v in IMPORT_PERMISSIONS
