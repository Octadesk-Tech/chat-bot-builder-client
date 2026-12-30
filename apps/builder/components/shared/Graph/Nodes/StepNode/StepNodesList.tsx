import {
  Center,
  Flex,
  HStack,
  Portal,
  Stack,
  Text,
  useEventListener,
} from '@chakra-ui/react'
import { PlusIcon } from 'assets/icons'
import {
  BlockErrorFallback,
  ErrorBoundary,
} from 'components/shared/ErrorBoundary'
import { Coordinates, useGraph } from 'contexts/GraphContext'
import {
  computeNearestPlaceholderIndex,
  useMouseOverThisBlock,
  useStepDnd,
} from 'contexts/GraphDndContext'
import { useHasTypebot, useTypebotActions } from 'contexts/TypebotContext'
import {
  DraggableStep,
  DraggableStepType,
  InputStepType,
  IntegrationStepType,
  LogicStepType,
  OctaBubbleStepType,
  OctaStepType,
  OctaWabaStepType,
  Step,
  StepType,
  WOZStepType,
} from 'models'
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { colors } from 'libs/theme'
import { StepNode } from './StepNode/StepNode'
import { StepNodeOverlay } from './StepNodeOverlay'

/**
 * The gap between two steps where a dragged step can be dropped. There is one
 * per step of every block and it is invisible unless a step is being dragged,
 * so it is a plain element with inline styles (no style resolution on mount)
 * and its label only exists while it shows.
 */
const SortPlaceholder = ({
  elementRef,
  isVisible,
  isExpanded,
}: {
  elementRef: (element: HTMLDivElement | null) => void
  isVisible: boolean
  isExpanded: boolean
}) => (
  <div
    ref={elementRef}
    style={{
      display: 'flex',
      alignItems: 'center',
      height: isVisible ? (isExpanded ? '50px' : '30px') : '2px',
      backgroundColor: colors.gray[300],
      visibility: isVisible ? 'visible' : 'hidden',
      borderRadius: '0.5rem',
      transition: isVisible ? 'height 200ms' : 'none',
    }}
  >
    {isVisible && (
      <Center w={'100%'} h={'100%'}>
        <HStack color={'gray'} fontWeight={'semibold'}>
          <PlusIcon />
          <Text>Adicionar aqui</Text>
        </HStack>
      </Center>
    )}
  </div>
)

type Props = {
  blockId: string
  steps: Step[]
  blockIndex: number
  blockRef: React.MutableRefObject<HTMLDivElement | null>
  isStartBlock: boolean
}
export const StepNodesList = ({
  blockId,
  steps,
  blockIndex,
  blockRef,
  isStartBlock,
}: Props) => {
  const {
    draggedStep,
    setDraggedStep,
    draggedStepType,
    setDraggedStepType,
  } = useStepDnd()
  const mouseOverThisBlock = useMouseOverThisBlock(blockId)
  const { createStep, detachStepFromBlock } = useTypebotActions()
  const hasTypebot = useHasTypebot()
  const { isReadOnly, getGraphPosition } = useGraph()
  const [expandedPlaceholderIndex, setExpandedPlaceholderIndex] = useState<
    number | undefined
  >()
  const placeholderRefs = useRef<HTMLDivElement[]>([])
  const [position, setPosition] = useState({
    x: 0,
    y: 0,
  })
  const [mousePositionInElement, setMousePositionInElement] = useState({
    x: 0,
    y: 0,
  })
  const isDraggingOnCurrentBlock =
    (draggedStep || draggedStepType) && mouseOverThisBlock !== undefined
  const showSortPlaceholders = !isStartBlock && (draggedStep || draggedStepType)

  useEffect(() => {
    if (!mouseOverThisBlock) setExpandedPlaceholderIndex(undefined)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mouseOverThisBlock])

  const handleMouseMoveGlobal = (event: MouseEvent) => {
    if (!draggedStep || draggedStep.blockId !== blockId) return
    const { clientX, clientY } = event
    setPosition({
      x: clientX - mousePositionInElement.x,
      y: clientY - mousePositionInElement.y,
    })
  }

  const handleMouseMoveOnBlock = (event: MouseEvent) => {
    if (!isDraggingOnCurrentBlock) return
    let nearestIndex = computeNearestPlaceholderIndex(
      event.pageY,
      placeholderRefs
    )
    if (blockEndedIndex >= 0 && nearestIndex > blockEndedIndex) {
      nearestIndex = blockEndedIndex
    }
    setExpandedPlaceholderIndex(nearestIndex)
  }

  const handleMouseUpOnBlock = (e: MouseEvent) => {
    setExpandedPlaceholderIndex(undefined)
    if (!isDraggingOnCurrentBlock) return
    const stepIndex = computeNearestPlaceholderIndex(e.clientY, placeholderRefs)
    if (blockEndedIndex >= 0 && stepIndex > blockEndedIndex) {
      setDraggedStep(undefined)
      setDraggedStepType(undefined)
      return
    }
    createStep(
      blockId,
      (draggedStep || draggedStepType) as DraggableStep | DraggableStepType,
      {
        blockIndex,
        stepIndex,
      }
    )
    setDraggedStep(undefined)
    setDraggedStepType(undefined)
  }

  const isRoutingStep = (type: StepType) =>
    [
      OctaBubbleStepType.END_CONVERSATION,
      OctaWabaStepType.CONTINUE_ON_SITE,
      OctaStepType.ASSIGN_TO_TEAM,
      OctaStepType.CALL_OTHER_BOT,
      WOZStepType.ASSIGN,
      InputStepType.CHOICE,
      LogicStepType.CONDITION,
      OctaWabaStepType.WHATSAPP_OPTIONS_LIST,
      OctaWabaStepType.WHATSAPP_BUTTONS_LIST,
      IntegrationStepType.WEBHOOK,
      IntegrationStepType.EXTERNAL_EVENT,
    ].includes(type as string as never)

  // Derived while rendering: as state set from an effect, every list rendered
  // twice each time it mounted.
  const blockEndedIndex = useMemo(
    () => steps.findIndex((s) => isRoutingStep(s.type)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [steps]
  )

  const handleStepMouseDown = useCallback(
    (stepIndex: number) =>
      (
        { absolute, relative }: { absolute: Coordinates; relative: Coordinates },
        step: DraggableStep
      ) => {
        if (isReadOnly) return
        placeholderRefs.current.splice(stepIndex + 1, 1)
        detachStepFromBlock({ blockIndex, stepIndex })
        setPosition(absolute)
        setMousePositionInElement(relative)
        setDraggedStep(step)
      },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isReadOnly, detachStepFromBlock, blockIndex, setDraggedStep]
  )

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const stableIndices = useMemo(
    () => steps.map((_, idx) => ({ blockIndex, stepIndex: idx })),
    [blockIndex, steps.length]
  )

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const stableOnMouseDown = useMemo(
    () => steps.map((_, idx) => handleStepMouseDown(idx)),
    [handleStepMouseDown, steps.length]
  )

  const handlePushElementRef =
    (idx: number) => (elem: HTMLDivElement | null) => {
      elem && (placeholderRefs.current[idx] = elem)
    }

  useEventListener(window, 'mousemove', handleMouseMoveGlobal)
  useEventListener(() => blockRef.current, 'mousemove', handleMouseMoveOnBlock)
  useEventListener(
    () => mouseOverThisBlock?.ref.current ?? null,
    'mouseup',
    handleMouseUpOnBlock,
    {
      capture: true,
    }
  )
  return (
    <Stack
      spacing={1}
      transition="none"
      pointerEvents={isReadOnly ? 'none' : 'auto'}
    >
      <SortPlaceholder
        elementRef={handlePushElementRef(0)}
        isVisible={!!showSortPlaceholders}
        isExpanded={expandedPlaceholderIndex === 0}
      />
      {hasTypebot &&
        steps.map((step, idx) => (
          <Fragment key={step.id}>
            <ErrorBoundary fallback={<BlockErrorFallback />} resetKey={step}>
              <StepNode
                step={step}
                indices={stableIndices[idx]}
                isConnectable={steps.length - 1 === idx}
                onMouseDown={stableOnMouseDown[idx]}
                isStartBlock={isStartBlock}
                unreachableNode={blockEndedIndex >= 0 && blockEndedIndex < idx}
              />
            </ErrorBoundary>
            {!isRoutingStep(step.type) && (
              <SortPlaceholder
                elementRef={handlePushElementRef(idx + 1)}
                isVisible={!!showSortPlaceholders}
                isExpanded={expandedPlaceholderIndex === idx + 1}
              />
            )}
          </Fragment>
        ))}
      {draggedStep && draggedStep.blockId === blockId && (
        <Portal>
          <StepNodeOverlay
            step={draggedStep}
            indices={{ blockIndex, stepIndex: 0 }}
            pos="fixed"
            top="0"
            left="0"
            style={{
              transform: `translate(${position.x}px, ${position.y}px) rotate(-2deg) scale(${getGraphPosition().scale})`,
            }}
            transformOrigin="0 0 0"
          />
        </Portal>
      )}
    </Stack>
  )
}
