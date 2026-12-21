import { useNavigate } from 'react-router'

/** Goes back where you came from; on a fresh tab (no history) goes to the fallback list instead. */
export function BackButton({ fallback, label = 'Back' }: { fallback: string; label?: string }) {
  const navigate = useNavigate()
  return (
    <button
      type="button"
      className="ghost back-button"
      onClick={() => ((window.history.state?.idx ?? 0) > 0 ? navigate(-1) : navigate(fallback))}
    >
      <span aria-hidden>←</span> {label}
    </button>
  )
}
