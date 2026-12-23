/**
 * A day's stacked workouts with number `i` set to `id` (null takes it out; `i`
 * past the end adds). Picking one that's already on the day swaps the two, so
 * a workout is never there twice and the order can be changed.
 */
export function restack(stack: number[], i: number, id: number | null): number[] {
  if (id == null) return stack.filter((_, j) => j !== i)
  const from = stack.indexOf(id)
  const out = [...stack]
  if (from >= 0 && i < stack.length) out[from] = stack[i]
  else if (from >= 0) return stack
  out[i] = id
  return out
}
