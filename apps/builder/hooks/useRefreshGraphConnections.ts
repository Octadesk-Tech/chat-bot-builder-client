import { useCallback, useRef } from 'react'
import { useGraph } from 'contexts/GraphContext'
import { Step } from 'models'
import { stepHasItems } from 'utils'

/**
 * Re-attaches edges after the items of a step changed (added, removed or
 * reordered in its settings): connectors can move inside the block without
 * the block changing size, which is the one case the endpoints store cannot
 * see by itself.
 */
export const useRefreshGraphConnections = () => {
  const { endpointsStore } = useGraph()
  const timeoutRefs = useRef<Array<ReturnType<typeof setTimeout>>>([])

  const refreshConnections = useCallback(
    (step: Step) => {
      if (!stepHasItems(step)) {
        return
      }

      timeoutRefs.current.forEach((timeout) => clearTimeout(timeout))
      timeoutRefs.current = []

      // After the settings modal has closed and the block has been drawn
      // with its new items.
      const timeout = setTimeout(() => endpointsStore.measureAll(), 0)

      timeoutRefs.current.push(timeout)
    },
    [endpointsStore]
  )

  const cleanup = useCallback(() => {
    timeoutRefs.current.forEach((timeout) => clearTimeout(timeout))
    timeoutRefs.current = []
  }, [])

  return { refreshConnections, cleanup }
}
