'use client'

import { Reorder, useDragControls, useReducedMotion } from 'framer-motion'
import { GripVertical } from 'lucide-react'
import { useId, useRef, useState, type ReactNode } from 'react'

interface SortableRowProps<T> {
  /** Identity used by Reorder to track this item across reorders. */
  value: T
  /** The row's existing markup — rendered untouched beside the drag handle. */
  children: ReactNode
  /** Localized aria-label for the drag handle. */
  handleLabel: string
  upLabel: string
  downLabel: string
  moveUp?: () => void
  moveDown?: () => void
  className?: string
}

/**
 * A drag-to-reorder row built on framer-motion's Reorder, with the grip handle
 * on the LEFT edge. The handle owns the drag (dragListener=false +
 * dragControls) so text inputs inside the row stay selectable. The handle is
 * vertically centered against the row so it reads correctly for both compact
 * text rows and tall product rows. Motion collapses to instant when the user
 * prefers reduced motion.
 *
 * Wrap the list in `<Reorder.Group as="div" axis="y" values={...} onReorder={...}>`
 * and render one SortableRow per item; the row's own markup goes in `children`,
 * so callers don't have to restructure existing JSX.
 */
export function SortableRow<T>({
  value,
  children,
  handleLabel,
  upLabel,
  downLabel,
  moveUp,
  moveDown,
  className,
}: SortableRowProps<T>) {
  const controls = useDragControls()
  const [open, setOpen] = useState(false)
  const handle = useRef<HTMLButtonElement>(null)
  const dragged = useRef(false)
  const actionsId = useId()
  const disabled = !moveUp && !moveDown
  function move(action?: () => void) {
    setOpen(false)
    action?.()
    // Reordering a keyed DOM node can drop focus even if React reuses it.
    requestAnimationFrame(() => handle.current?.focus())
  }
  const reduceMotion = useReducedMotion()

  return (
    <Reorder.Item
      value={value}
      as="div"
      dragListener={false}
      dragControls={controls}
      onDragStart={() => {
        dragged.current = true
        setOpen(false)
      }}
      transition={reduceMotion ? { duration: 0 } : undefined}
      className={className}
    >
      <div className="flex items-stretch gap-2">
        <div
          className="relative flex"
          onBlur={event => {
            if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
          }}
          onKeyDown={event => {
            if (event.key === 'Escape' && open) {
              event.preventDefault()
              setOpen(false)
              handle.current?.focus()
            }
          }}
        >
          <button
            ref={handle}
            type="button"
            aria-label={handleLabel}
            aria-expanded={open}
            aria-controls={open ? actionsId : undefined}
            aria-keyshortcuts="ArrowUp ArrowDown"
            disabled={disabled}
            onPointerDown={event => {
              if (disabled) return
              dragged.current = false
              event.preventDefault()
              controls.start(event)
            }}
            onClick={event => {
              if (event.detail && dragged.current) return
              event.currentTarget.focus()
              setOpen(value => !value)
            }}
            onKeyDown={event => {
              if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
                event.preventDefault()
                move(event.key === 'ArrowUp' ? moveUp : moveDown)
              }
            }}
            className="flex min-w-7 shrink-0 touch-none cursor-grab items-center justify-center px-1 text-muted-foreground transition-colors duration-150 hover:text-foreground active:cursor-grabbing disabled:cursor-default disabled:opacity-30"
          >
            <GripVertical className="h-4 w-4" />
          </button>
          {open && (
            <div id={actionsId} className="absolute left-full top-1/2 z-20 grid w-max -translate-y-1/2 rounded-md border bg-background p-1 shadow-md">
              {moveUp && <button type="button" className="min-h-11 rounded px-3 text-left text-sm hover:bg-muted" onClick={() => move(moveUp)}>{upLabel}</button>}
              {moveDown && <button type="button" className="min-h-11 rounded px-3 text-left text-sm hover:bg-muted" onClick={() => move(moveDown)}>{downLabel}</button>}
            </div>
          )}
        </div>
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </Reorder.Item>
  )
}
