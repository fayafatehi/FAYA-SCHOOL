"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useT } from "@/components/app/locale-provider"
import { Button } from "@/components/ui/button"
import { Eraser } from "lucide-react"

/**
 * FUT-10 batch 3: the pad the responsible adult signs on, drawn with a
 * finger or a stylus. Pure client-side canvas — the stroke image leaves the
 * device only when the driver saves, and the server stores it verbatim.
 * The drawing is exported as a data:image/png data URL, exactly the shape
 * POST /api/v1/transport/sign accepts.
 */
export function SignaturePad({ onChange }: { onChange: (dataUrl: string | null) => void }) {
  const t = useT()
  const dp = t.driverConsole
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const drawing = useRef(false)
  const [hasInk, setHasInk] = useState(false)

  // Paint the white background once — a transparent PNG would render oddly
  // on dark surfaces and in the family's records.
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext("2d")
    if (!ctx) return
    ctx.fillStyle = "#ffffff"
    ctx.fillRect(0, 0, canvas.width, canvas.height)
  }, [])

  const emit = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    onChange(hasInk ? canvas.toDataURL("image/png") : null)
  }, [hasInk, onChange])

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current
    if (!canvas) return null
    const rect = canvas.getBoundingClientRect()
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    }
  }

  const start = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const ctx = canvasRef.current?.getContext("2d")
    const p = point(e)
    if (!ctx || !p) return
    e.currentTarget.setPointerCapture(e.pointerId)
    drawing.current = true
    ctx.strokeStyle = "#1c3478"
    ctx.lineWidth = 2.5
    ctx.lineCap = "round"
    ctx.lineJoin = "round"
    ctx.beginPath()
    ctx.moveTo(p.x, p.y)
    ctx.lineTo(p.x + 0.1, p.y + 0.1)
    ctx.stroke()
    setHasInk(true)
  }

  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return
    const ctx = canvasRef.current?.getContext("2d")
    const p = point(e)
    if (!ctx || !p) return
    ctx.lineTo(p.x, p.y)
    ctx.stroke()
  }

  const end = () => {
    if (!drawing.current) return
    drawing.current = false
    emit()
  }

  const clear = () => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext("2d")
    if (!canvas || !ctx) return
    ctx.fillStyle = "#ffffff"
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    setHasInk(false)
    onChange(null)
  }

  return (
    <div className="space-y-1.5">
      <canvas
        ref={canvasRef}
        width={300}
        height={120}
        className="h-[120px] w-full max-w-[360px] cursor-crosshair rounded border bg-white touch-none"
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={end}
        onPointerLeave={end}
        data-testid="signature-pad-canvas"
        aria-label={dp.signatureAlt}
      />
      <div>
        <Button type="button" size="sm" variant="outline" onClick={clear} disabled={!hasInk} data-testid="signature-pad-clear">
          <Eraser className="size-4" />
          {dp.padClear}
        </Button>
      </div>
    </div>
  )
}
