"use client"

import { Skeleton } from "@/components/ui/skeleton"

export function DataTable<T extends { id?: string }>({
  columns,
  rows,
  loading = false,
  page,
  pages,
  onPageChange,
  empty,
}: {
  columns: {
    key: string
    header: string
    render?: (row: T) => React.ReactNode
    className?: string
  }[]
  rows: T[]
  loading?: boolean
  page?: number
  pages?: number
  onPageChange?: (p: number) => void
  empty?: React.ReactNode
}) {
  if (loading) {
    return (
      <div className="space-y-2 p-4">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-10 w-full" />
        ))}
      </div>
    )
  }

  if (rows.length === 0) {
    return <div className="text-muted-foreground p-8 text-center text-sm">{empty ?? "—"}</div>
  }

  return (
    <div>
      <div className="w-full overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b">
              {columns.map((c) => (
                <th key={c.key} className={`text-muted-foreground px-3 py-2.5 text-start font-medium whitespace-nowrap ${c.className ?? ""}`}>
                  {c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row: T & Record<string, unknown>, ri: number) => (
              <tr key={String(row.id ?? ri)} className="hover:bg-muted/40 border-b transition-colors last:border-0">
                {columns.map((c) => (
                  <td key={c.key} className={`px-3 py-2.5 align-middle ${c.className ?? ""}`}>
                    {c.render ? c.render(row) : String(row[c.key] ?? "—")}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {page !== undefined && pages !== undefined && onPageChange && pages > 1 && (
        <div className="flex items-center justify-end gap-2 border-t px-3 py-2">
          <button
            className="hover:bg-accent rounded-md border px-3 py-1.5 text-xs disabled:opacity-40"
            disabled={page <= 1}
            onClick={() => onPageChange(page - 1)}
          >
            ‹
          </button>
          <span className="text-muted-foreground text-xs">
            {page} / {pages}
          </span>
          <button
            className="hover:bg-accent rounded-md border px-3 py-1.5 text-xs disabled:opacity-40"
            disabled={page >= pages}
            onClick={() => onPageChange(page + 1)}
          >
            ›
          </button>
        </div>
      )}
    </div>
  )
}
