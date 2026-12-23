import { useEffect, useRef, type ReactNode } from 'react'

/** Details over the page: a sheet from the bottom on phones, a centered panel on wide screens. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (d && !d.open) d.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-label={title}
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()} // the backdrop
    >
      <div className="sheet-body stack">
        <div className="sheet-head">
          <h2>{title}</h2>
          <button className="icon-btn" aria-label="Close" onClick={() => ref.current?.close()}>×</button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
