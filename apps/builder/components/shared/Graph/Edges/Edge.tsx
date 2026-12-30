import {
  Coordinates,
  useBlockCoordinates,
  useEndpointOffset,
  useGraph,
  useGraphInteraction,
} from 'contexts/GraphContext'
import React, { memo, useEffect, useMemo, useState } from 'react'
import {
  getAnchorsPosition,
  computeEdgePath,
  getSourceEndpointId,
} from 'services/graph'
import { Edge as EdgeProps } from 'models'
import { Portal, useDisclosure } from '@chakra-ui/react'
import { useTypebotActions } from 'contexts/TypebotContext'
import { EdgeMenu } from './EdgeMenu'
import { colors } from 'libs/theme'

export type AnchorsPositionProps = {
  sourcePosition: Coordinates
  targetPosition: Coordinates
  sourceType: 'right' | 'left'
  totalSegments: number
}

/** Used until a connector is measured for the first time. */
const DEFAULT_ENDPOINT_OFFSET = 20

export const Edge = memo(({ edge }: { edge: EdgeProps }) => {
  const { deleteEdge } = useTypebotActions()
  const { isReadOnly, setPreviewingEdge } = useGraph()
  const isSelected = useGraphInteraction(
    ({ previewingEdge }) => previewingEdge?.id === edge.id
  )
  const [isMouseOver, setIsMouseOver] = useState(false)
  const { isOpen, onOpen, onClose } = useDisclosure()
  const [edgeMenuPosition, setEdgeMenuPosition] = useState({ x: 0, y: 0 })

  const isPreviewing = isMouseOver || isSelected

  const sourceBlockCoordinates = useBlockCoordinates(edge.from.blockId)
  const targetBlockCoordinates = useBlockCoordinates(edge.to.blockId)

  // Where the two connectors sit inside their blocks. Measured by the
  // endpoints store when a block changes, so nothing here depends on where
  // the board is: panning and zooming do not re-render edges.
  const sourceOffset =
    useEndpointOffset('source', getSourceEndpointId(edge)) ??
    DEFAULT_ENDPOINT_OFFSET
  const targetOffset =
    useEndpointOffset('target', edge.to.stepId) ?? DEFAULT_ENDPOINT_OFFSET

  const sourceTop = sourceBlockCoordinates
    ? sourceBlockCoordinates.y + sourceOffset
    : undefined

  const targetTop =
    edge?.to.stepId && targetBlockCoordinates
      ? targetBlockCoordinates.y + targetOffset
      : undefined

  const path = useMemo(() => {
    if (!sourceBlockCoordinates || !targetBlockCoordinates) return ``
    const effectiveSourceTop = sourceTop ?? sourceBlockCoordinates.y + 20
    const anchorsPosition = getAnchorsPosition({
      sourceBlockCoordinates,
      targetBlockCoordinates,
      sourceTop: effectiveSourceTop,
      targetTop,
    })
    return computeEdgePath(anchorsPosition)
  }, [
    sourceBlockCoordinates?.x,
    sourceBlockCoordinates?.y,
    targetBlockCoordinates?.x,
    targetBlockCoordinates?.y,
    sourceTop,
    targetTop,
  ])

  const handleMouseEnter = () => setIsMouseOver(true)

  const handleMouseLeave = () => setIsMouseOver(false)

  const handleEdgeClick = () => {
    setPreviewingEdge(edge)
  }

  const handleContextMenuTrigger = (e: React.MouseEvent) => {
    if (isReadOnly) return
    e.preventDefault()
    setEdgeMenuPosition({ x: e.clientX, y: e.clientY })
    onOpen()
  }

  const handleDeleteEdge = () => deleteEdge(edge.id)

  useEffect(() => {
    if (!isOpen) return

    const handleGlobalContextMenu = () => {
      onClose()
    }

    document.addEventListener('contextmenu', handleGlobalContextMenu, true)

    return () => {
      document.removeEventListener('contextmenu', handleGlobalContextMenu, true)
    }
  }, [isOpen, onClose])

  return (
    <>
      <path
        data-testid="clickable-edge"
        d={path}
        strokeWidth="12px"
        stroke="white"
        fill="none"
        pointerEvents="stroke"
        style={{ cursor: 'pointer', visibility: 'hidden' }}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        onClick={handleEdgeClick}
        onContextMenu={handleContextMenuTrigger}
      />
      <path
        data-testid="edge"
        d={path}
        stroke={isPreviewing ? colors.blue[400] : colors.gray[400]}
        strokeWidth="2px"
        markerEnd={isPreviewing ? 'url(#blue-arrow)' : 'url(#arrow)'}
        fill="none"
      />
      {isOpen && (
        <Portal>
          <EdgeMenu
            isOpen={isOpen}
            position={edgeMenuPosition}
            onDeleteEdge={handleDeleteEdge}
            onClose={onClose}
          />
        </Portal>
      )}
    </>
  )
})
