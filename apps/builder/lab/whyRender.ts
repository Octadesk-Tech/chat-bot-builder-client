import { useRef } from 'react'

/**
 * Diagnostic for hunting re-render cascades: counts, per component, which of
 * the given values changed between two renders. Not imported anywhere by
 * default. To use it, call it temporarily inside the component under
 * suspicion, passing its props and the context values it reads:
 *
 *   useWhyRender('BlockNode', { ...useGraph(), ...useStepDnd(), block })
 *
 * then read window.__boardLabRenders in the lab, and remove the call.
 */
export const useWhyRender = (name: string, values: Record<string, unknown>) => {
  const previous = useRef<Record<string, unknown>>()
  if (typeof window === 'undefined') return
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const all = ((window as any).__boardLabRenders ??= {}) as Record<
    string,
    Record<string, number>
  >
  const counts = (all[name] ??= {})
  counts['(renders)'] = (counts['(renders)'] ?? 0) + 1
  if (previous.current) {
    let changed = false
    for (const key of Object.keys(values)) {
      if (!Object.is(previous.current[key], values[key])) {
        counts[key] = (counts[key] ?? 0) + 1
        changed = true
      }
    }
    if (!changed) counts['(nothing tracked)'] = (counts['(nothing tracked)'] ?? 0) + 1
  } else counts['(mounts)'] = (counts['(mounts)'] ?? 0) + 1
  previous.current = values
}
