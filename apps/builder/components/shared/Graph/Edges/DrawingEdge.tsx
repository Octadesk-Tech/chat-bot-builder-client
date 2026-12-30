import { useEventListener } from '@chakra-ui/react'
import assert from 'assert'
import {
  useGraph,
  useBlockCoordinates,
  useEndpointOffset,
  useGraphInteraction,
  ConnectingIds,
} from 'contexts/GraphContext'
import { useTypebotActions } from 'contexts/TypebotContext/TypebotContext'
import { colors } from 'libs/theme'
import React, { useMemo, useState } from 'react'
import {
  computeConnectingEdgePath,
  computeEdgePathToMouse,
} from 'services/graph'

export const DrawingEdge = () => {
  const { setConnectingIds, getGraphPosition } = useGraph()
  const connectingIds = useGraphInteraction((state) => state.connectingIds)
  const { createEdge } = useTypebotActions()
  const [mousePosition, setMousePosition] = useState({ x: 0, y: 0 })

  const sourceBlockCoordinates = useBlockCoordinates(
    connectingIds?.source.blockId
  )
  const targetBlockCoordinates = useBlockCoordinates(
    connectingIds?.target?.blockId
  )

  const sourceOffset = useEndpointOffset(
    'source',
    connectingIds?.source.itemId ?? connectingIds?.source.stepId
  )
  const targetOffset = useEndpointOffset(
    'target',
    connectingIds?.target?.stepId
  )

  const sourceTop =
    sourceBlockCoordinates && sourceOffset !== undefined
      ? sourceBlockCoordinates.y + sourceOffset
      : undefined

  const targetTop =
    targetBlockCoordinates && targetOffset !== undefined
      ? targetBlockCoordinates.y + targetOffset
      : undefined

  const path = useMemo(() => {
    if (!sourceTop || !sourceBlockCoordinates) return ``

    return targetBlockCoordinates
      ? computeConnectingEdgePath({
          sourceBlockCoordinates,
          targetBlockCoordinates,
          sourceTop,
          targetTop,
        })
      : computeEdgePathToMouse({
          sourceBlockCoordinates,
          mousePosition,
          sourceTop,
        })
  }, [
    sourceTop,
    sourceBlockCoordinates,
    targetBlockCoordinates,
    targetTop,
    mousePosition,
  ])

  const handleMouseMove = (e: MouseEvent) => {
    // Where the board is at this instant, not where it last settled: the
    // board may be moving under the pointer (auto-pan near the window border).
    const graphPosition = getGraphPosition()
    const coordinates = {
      x: (e.clientX - graphPosition.x) / graphPosition.scale,
      y: (e.clientY - graphPosition.y) / graphPosition.scale,
    }
    setMousePosition(coordinates)
  }
  useEventListener(window, 'mousemove', handleMouseMove)
  useEventListener(window, 'mouseup', () => {
    if (connectingIds?.target) createNewEdge(connectingIds)
    setConnectingIds(null)
  })

  const createNewEdge = (connectingIds: ConnectingIds) => {
    assert(connectingIds.target)
    createEdge({ from: connectingIds.source, to: connectingIds.target })
  }

  if ((mousePosition.x === 0 && mousePosition.y === 0) || !connectingIds)
    return <></>
  return (
    <path
      d={path}
      stroke={colors.blue[400]}
      strokeWidth="2px"
      markerEnd="url(#blue-arrow)"
      fill="none"
    />
  )
}
