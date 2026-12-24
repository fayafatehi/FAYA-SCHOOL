"use client"

import { useState } from "react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { apiRequest } from "@/components/app/api-client"
import { useT } from "@/components/app/locale-provider"

/** Lets a teacher or exam manager allow one bank question in practice quizzes. */
export function PracticeSwitch({
  question,
  onChanged,
}: {
  question: { id: string; practiceAllowed: boolean; usedInExam: boolean }
  onChanged: () => void
}) {
  const t = useT()
  const pq = t.practiceQuestions
  const [saving, setSaving] = useState(false)
  const inputId = `practice-${question.id}`

  // A question used in an exam is never served, whatever was chosen before.
  if (question.usedInExam) return <Badge variant="warning">{pq.usedInExam}</Badge>

  async function change(practiceAllowed: boolean) {
    setSaving(true)
    try {
      await apiRequest("/api/v1/question-bank/practice", {
        method: "PATCH",
        body: JSON.stringify({ questionId: question.id, practiceAllowed }),
      })
      toast.success(practiceAllowed ? pq.on : pq.off)
      onChanged()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t.common.errorGeneric)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex items-center gap-2">
      <Switch id={inputId} checked={question.practiceAllowed} disabled={saving} onCheckedChange={change} data-testid="practice-switch" />
      <Label htmlFor={inputId} className="text-xs">
        {pq.allow}
      </Label>
    </div>
  )
}
