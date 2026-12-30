import { BoxProps, Flex } from '@chakra-ui/react'
import {
  useCoordinatesReady,
  useGraph,
  useGraphInteraction,
} from 'contexts/GraphContext'
import { Source } from 'models'
import { colors } from 'libs/theme'
import React, { CSSProperties, MouseEvent, useEffect, useRef } from 'react'

const connectorRingStyle: CSSProperties = {
  display: 'flex',
  justifyContent: 'center',
  alignItems: 'center',
  width: '20px',
  height: '20px',
  backgroundColor: colors.gray[100],
  borderRadius: '9999px',
}

const connectorDotStyle: CSSProperties = {
  display: 'flex',
  width: '13px',
  height: '13px',
  borderRadius: '9999px',
  borderWidth: '3.5px',
  borderStyle: 'solid',
  boxShadow: '0 1px 2px 0 rgba(0, 0, 0, 0.05)',
}

export const SourceEndpoint = ({
  source,
  ...props
}: BoxProps & {
  source: Source
}) => {
  const { setConnectingIds, addSourceEndpoint, removeSourceEndpoint } =
    useGraph()
  const isPreviewing = useGraphInteraction(
    ({ previewingEdge }) =>
      previewingEdge?.from.stepId === source.stepId &&
      previewingEdge.from.itemId === source.itemId
  )
  const coordinatesReady = useCoordinatesReady()
  const ref = useRef<HTMLDivElement | null>(null)

  const handleMouseDown = (e: MouseEvent<HTMLDivElement>) => {
    e.stopPropagation()
    e.preventDefault()
    setConnectingIds({ source })
  }

  useEffect(() => {
    if (!ref.current || !coordinatesReady) return
    const id = source.itemId ?? source.stepId
    addSourceEndpoint({ id, ref })
    return () => removeSourceEndpoint(id, ref)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coordinatesReady])

  return (
    <Flex
      ref={ref}
      data-testid="endpoint"
      boxSize="32px"
      rounded="full"
      onMouseDownCapture={handleMouseDown}
      cursor="copy"
      justify="center"
      align="center"
      pointerEvents="all"
      {...props}
    >
      {/* Plain elements: there is a connector per step and per item, and
          these two never change shape. */}
      <div style={connectorRingStyle}>
        <div
          style={{
            ...connectorDotStyle,
            borderColor: isPreviewing ? colors.blue[300] : colors.blue[200],
          }}
        />
      </div>
    </Flex>
  )
}
