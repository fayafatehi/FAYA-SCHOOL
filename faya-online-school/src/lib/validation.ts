// Shared zod schemas for date/datetime validation on API routes.

import { z } from "zod"

/** Date string in YYYY-MM-DD format; rejects semantically invalid dates (e.g. 2024-02-31). */
export const dateString = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "must be a date in YYYY-MM-DD format")
  .refine((v) => {
    const d = new Date(`${v}T00:00:00.000Z`)
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v
  }, "must be a valid calendar date")

/** ISO datetime string (e.g. 2024-05-01T08:30 or 2024-05-01T08:30:00Z); rejects invalid dates. */
export const isoDateTime = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})?$/, "must be an ISO datetime (YYYY-MM-DDTHH:mm)")
  .refine((v) => !Number.isNaN(new Date(v).getTime()), "must be a valid datetime")
  .refine((v) => {
    const datePart = v.split("T")[0]
    const d = new Date(`${datePart}T00:00:00.000Z`)
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === datePart
  }, "must be a valid calendar date")
