import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import Icon from './Icon.jsx'

// The shape of a listing card's photo. What's inside the frame is exactly what the card shows.
const ASPECT = 4 / 3
const MAX_ZOOM = 4
const OUT_MAX = 1600 // longest side of the saved photo, the same size the Sell page shrinks to

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))

// Crop a picked photo to the card's 4:3 shape: drag to move, pinch / wheel / slider to zoom,
// rotate in quarter turns. `onDone(file)` gets the cropped JPEG, or the photo as it was with
// "Use without cropping". `onCancel` leaves it out. `step` / `steps` say "Photo 1 of 3".
export default function PhotoCropper({ file, step = 1, steps = 1, onDone, onCancel }) {
  const frame = useRef(null)
  const pointers = useRef(new Map())
  const [src, setSrc] = useState(null) // the photo, or its rotated copy
  const [source, setSource] = useState(file) // the File/Blob `src` shows
  const [natural, setNatural] = useState(null) // { w, h } once it's loaded
  const [box, setBox] = useState({ w: 0, h: 0 }) // the frame on screen
  const [zoom, setZoom] = useState(1) // 1 = the photo just covers the frame
  const [center, setCenter] = useState(null) // the photo's pixel at the frame's centre
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const url = URL.createObjectURL(source)
    setSrc(url)
    setNatural(null)
    return () => URL.revokeObjectURL(url)
  }, [source])

  // A new photo from the queue starts fresh.
  useEffect(() => {
    setSource(file)
    setFailed(false)
  }, [file])

  useLayoutEffect(() => {
    const el = frame.current
    if (!el) return
    const measure = () => setBox({ w: el.clientWidth, h: el.clientHeight })
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Esc leaves this photo out; the page behind doesn't scroll while this is open.
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && !busy && onCancel()
    document.addEventListener('keydown', onKey)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
    }
  }, [onCancel, busy])

  const cover = natural && box.w ? Math.max(box.w / natural.w, box.h / natural.h) : 1
  const scale = cover * zoom

  // Keep the frame covered: the centre can't come closer to an edge than half the frame.
  const fit = useCallback(
    (c, s) => {
      if (!natural || !box.w) return c
      const hx = box.w / (2 * s)
      const hy = box.h / (2 * s)
      return { x: clamp(c.x, hx, natural.w - hx), y: clamp(c.y, hy, natural.h - hy) }
    },
    [natural, box.w, box.h]
  )

  useEffect(() => {
    if (natural) setCenter((c) => fit(c || { x: natural.w / 2, y: natural.h / 2 }, scale))
  }, [natural, scale, fit])

  // Zoom keeping the point under the finger / cursor (frame coordinates) where it is.
  function zoomTo(next, at = { x: box.w / 2, y: box.h / 2 }) {
    if (!center) return
    const z = clamp(next, 1, MAX_ZOOM)
    const s = cover * z
    const px = center.x + (at.x - box.w / 2) / scale
    const py = center.y + (at.y - box.h / 2) / scale
    setZoom(z)
    setCenter(fit({ x: px - (at.x - box.w / 2) / s, y: py - (at.y - box.h / 2) / s }, s))
  }

  function moveBy(dx, dy) {
    setCenter((c) => c && fit({ x: c.x - dx / scale, y: c.y - dy / scale }, scale))
  }

  const local = (e) => {
    const r = frame.current.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  function onPointerDown(e) {
    frame.current.setPointerCapture(e.pointerId)
    pointers.current.set(e.pointerId, local(e))
  }

  function onPointerMove(e) {
    const p = pointers.current
    if (!p.has(e.pointerId)) return
    const before = [...p.values()]
    const prev = p.get(e.pointerId)
    const now = local(e)
    p.set(e.pointerId, now)
    if (p.size === 1) {
      moveBy(now.x - prev.x, now.y - prev.y)
    } else if (p.size === 2) {
      // Pinch: zoom by how much the two fingers spread, around the point between them.
      const after = [...p.values()]
      const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)
      const d0 = dist(before[0], before[1])
      if (d0 > 0) {
        zoomTo(zoom * (dist(after[0], after[1]) / d0), {
          x: (after[0].x + after[1].x) / 2,
          y: (after[0].y + after[1].y) / 2,
        })
      }
    }
  }

  function onPointerUp(e) {
    pointers.current.delete(e.pointerId)
  }

  // A plain wheel zooms here (the page behind can't scroll anyway).
  useEffect(() => {
    const el = frame.current
    if (!el) return
    const onWheel = (e) => {
      e.preventDefault()
      const r = el.getBoundingClientRect()
      zoomTo(zoom * Math.exp(-e.deltaY / 400), { x: e.clientX - r.left, y: e.clientY - r.top })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  })

  function onKeyDown(e) {
    const step = e.shiftKey ? 40 : 10
    const keys = {
      ArrowLeft: () => moveBy(step, 0),
      ArrowRight: () => moveBy(-step, 0),
      ArrowUp: () => moveBy(0, step),
      ArrowDown: () => moveBy(0, -step),
      '+': () => zoomTo(zoom * 1.1),
      '=': () => zoomTo(zoom * 1.1),
      '-': () => zoomTo(zoom / 1.1),
    }
    if (keys[e.key]) {
      e.preventDefault()
      keys[e.key]()
    }
  }

  async function draw(width, height, paint) {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#fff' // transparent PNGs get white, not black
    ctx.fillRect(0, 0, width, height)
    paint(ctx)
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9))
    if (!blob) throw new Error("Couldn't process that photo. Try a different one.")
    return blob
  }

  async function bitmap() {
    return createImageBitmap(source, { imageOrientation: 'from-image' }) // phone photos store their rotation separately
  }

  // Quarter turn clockwise: a rotated copy becomes the photo being cropped.
  async function rotate() {
    setBusy(true)
    try {
      const img = await bitmap()
      const blob = await draw(img.height, img.width, (ctx) => {
        ctx.translate(img.height, 0)
        ctx.rotate(Math.PI / 2)
        ctx.drawImage(img, 0, 0)
      })
      img.close?.()
      setZoom(1)
      setCenter(null)
      setSource(blob)
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  async function finish(crop) {
    if (!crop) {
      onDone(source === file ? file : new File([source], 'photo.jpg', { type: 'image/jpeg' }))
      return
    }
    setBusy(true)
    try {
      const img = await bitmap()
      const cw = box.w / scale
      const ch = box.h / scale
      const x = center.x - cw / 2
      const y = center.y - ch / 2
      const out = Math.min(1, OUT_MAX / Math.max(cw, ch))
      const w = Math.max(1, Math.round(cw * out))
      const blob = await draw(w, Math.round(w / ASPECT), (ctx) => ctx.drawImage(img, x, y, cw, ch, 0, 0, w, Math.round(w / ASPECT)))
      img.close?.()
      onDone(new File([blob], 'photo.jpg', { type: 'image/jpeg' }))
    } catch {
      setFailed(true)
      setBusy(false)
    }
  }

  const ready = natural && center && box.w > 0
  const size = natural ? { w: natural.w * scale, h: natural.h * scale } : null

  return (
    <div className="fixed inset-0 z-[120] flex items-end justify-center bg-ink/60 sm:items-center sm:p-6">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Crop photo ${step} of ${steps}`}
        className="flex max-h-[100dvh] w-full max-w-[560px] flex-col gap-4 overflow-y-auto rounded-t-card bg-paper p-4 sm:rounded-card sm:p-6"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-2xl leading-tight">Crop photo{steps > 1 ? ` ${step} of ${steps}` : ''}</h2>
            <p className="mt-1 text-sm text-ink-soft">
              Drag to move, pinch or scroll to zoom. The frame is what buyers see on the card.
            </p>
          </div>
          <button type="button" aria-label="Leave this photo out" title="Leave this photo out" onClick={onCancel} disabled={busy} className="btn-icon flex-none border-transparent">
            <Icon name="x" />
          </button>
        </div>

        <div
          ref={frame}
          tabIndex={0}
          aria-label="Photo position. Drag, or use the arrow keys to move it, and plus or minus to zoom."
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onKeyDown={onKeyDown}
          className="relative w-full cursor-grab touch-none select-none overflow-hidden rounded-card bg-tile active:cursor-grabbing"
          style={{ aspectRatio: '4 / 3' }}
        >
          {src && !failed && (
            <img
              src={src}
              alt=""
              draggable={false}
              onLoad={(e) => setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
              onError={() => setFailed(true)}
              className="pointer-events-none absolute left-0 top-0 max-w-none origin-top-left"
              style={ready ? {
                width: size.w,
                height: size.h,
                transform: `translate(${box.w / 2 - center.x * scale}px, ${box.h / 2 - center.y * scale}px)`,
              } : { opacity: 0 }}
            />
          )}
          {/* Thirds, to help line things up. */}
          {ready && (
            <div aria-hidden className="pointer-events-none absolute inset-0">
              <div className="absolute inset-y-0 left-1/3 w-px bg-white/60" />
              <div className="absolute inset-y-0 left-2/3 w-px bg-white/60" />
              <div className="absolute inset-x-0 top-1/3 h-px bg-white/60" />
              <div className="absolute inset-x-0 top-2/3 h-px bg-white/60" />
            </div>
          )}
          {failed && (
            <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-[15px] text-ink-soft">
              This photo can't be cropped here. You can still use it as it is.
            </p>
          )}
        </div>

        <div className="flex items-center gap-3">
          <button type="button" className="btn-icon" aria-label="Zoom out" onClick={() => zoomTo(zoom / 1.25)} disabled={!ready || zoom <= 1}>
            <Icon name="zoom-out" />
          </button>
          <input
            type="range"
            min={1}
            max={MAX_ZOOM}
            step={0.01}
            value={zoom}
            onChange={(e) => zoomTo(Number(e.target.value))}
            disabled={!ready}
            aria-label="Zoom"
            className="h-11 min-w-0 flex-1 cursor-pointer accent-brand"
          />
          <button type="button" className="btn-icon" aria-label="Zoom in" onClick={() => zoomTo(zoom * 1.25)} disabled={!ready || zoom >= MAX_ZOOM}>
            <Icon name="zoom-in" />
          </button>
          <button type="button" className="btn-icon" aria-label="Rotate a quarter turn" title="Rotate" onClick={rotate} disabled={busy || failed || !ready}>
            <Icon name="rotate-cw" />
          </button>
        </div>

        <div className="flex flex-wrap gap-3">
          <button type="button" className="btn-primary flex-[1_1_200px]" onClick={() => finish(true)} disabled={busy || !ready || failed} autoFocus>
            <Icon name="crop" />{busy ? 'Saving…' : 'Use photo'}
          </button>
          <button type="button" className="btn-secondary flex-[1_1_200px] whitespace-nowrap" onClick={() => finish(false)} disabled={busy}>
            Use without cropping
          </button>
        </div>
      </div>
    </div>
  )
}
