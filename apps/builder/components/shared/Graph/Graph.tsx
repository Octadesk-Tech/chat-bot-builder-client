import {
  Flex,
  FlexProps,
  useEventListener,
  Stack,
  Tooltip,
  IconButton,
} from '@chakra-ui/react'
import { RedoIcon, UndoIcon } from 'assets/icons'
import React, {
  useRef,
  useEffect,
  useLayoutEffect,
  useState,
  memo,
  useCallback,
} from 'react'
import {
  blockWidth,
  Coordinates,
  useGraph,
  useGraphInteraction,
  ViewportStore,
} from 'contexts/GraphContext'
import { useStepDnd } from 'contexts/GraphDndContext'
import { useTypebot } from 'contexts/TypebotContext/TypebotContext'
import { DraggableStepType, PublicTypebot, Typebot } from 'models'
import { AnswersCount } from 'services/analytics'
import { useThrottledCallback } from 'use-debounce'
import { DraggableCore, DraggableData, DraggableEvent } from 'react-draggable'
import GraphContent from './GraphContent'
import cuid from 'cuid'
import { headerHeight } from '../TypebotHeader'
import { ZoomButtons } from './ZoomButtons'

const maxScale = 2.0
const minScale = 0.2
const zoomButtonsScaleStep = 0.2
const hideEdgesOn = ['graph-content', 'block-node-']
const showEdgesTimeOut = 500

export const Graph = memo(
  ({
    typebot,
    answersCounts,
    onUnlockProPlanClick,
    ...props
  }: {
    typebot?: Typebot | PublicTypebot
    answersCounts?: AnswersCount[]
    onUnlockProPlanClick?: () => void
  } & FlexProps) => {
    const {
      draggedStepType,
      setDraggedStepType,
      draggedStep,
      setDraggedStep,
      draggedItem,
      setDraggedItem,
    } = useStepDnd()

    const graphContainerRef = useRef<HTMLDivElement | null>(null)

    const graphContentRef = useRef<HTMLDivElement | null>(null)

    const editorContainerRef = useRef<HTMLDivElement | null>(null)

    const {
      createBlock,
      undo,
      redo,
      canUndo,
      canRedo,
    } = useTypebot()
    const {
      setOpenedStepId,
      updateBlockCoordinates,
      getBlockCoordinates,
      setPreviewingEdge,
      getConnectingIds,
      goToBegining,
      viewportStore,
    } = useGraph()
    const draggingBlockId = useGraphInteraction(
      (state) => state.draggingBlockId
    )
    // The position of the board is not React state: every wheel and drag
    // event moves it, and a render of the board per event is what made panning
    // heavy. It lives in the viewport store and is written straight to the
    // board element here.
    const setGraphPosition = viewportStore.setLive

    const [isMovingBoard, setIsMovingBoard] = useState(false)

    useLayoutEffect(() => {
      const applyTransform = () => {
        if (!graphContentRef.current) return
        const { x, y, scale } = viewportStore.getLive()
        graphContentRef.current.style.transform = `translate(${Number(
          x.toFixed(2)
        )}px, ${Number(y.toFixed(2))}px) scale(${Number(scale.toFixed(2))})`
      }
      applyTransform()
      return viewportStore.subscribeLive(applyTransform)
    }, [viewportStore])

    const [autoMoveDirection, setAutoMoveDirection] = useState<
      'top' | 'right' | 'bottom' | 'left' | undefined
    >()

    const lastMousePosRef = useRef<{ x: number; y: number } | null>(null)
    const dragOffsetRef = useRef<{ x: number; y: number } | null>(null)
    const prevDraggingIdRef = useRef<string | undefined>(undefined)

    useAutoMoveBoard(autoMoveDirection, setGraphPosition)

    useEffect(() => {
      window.addEventListener('message', handleEventListeners)

      return () => window.removeEventListener('message', handleEventListeners)
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [typebot])

    useEffect(() => {
      if (!typebot) return
      setIsMovingBoard(true)
      goToBegining()
      const timer = setTimeout(() => {
        setIsMovingBoard(false)
      }, showEdgesTimeOut)
      return () => clearTimeout(timer)
    }, [])

    useEffect(() => {
      if (!draggingBlockId || !lastMousePosRef.current) {
        dragOffsetRef.current = null
        prevDraggingIdRef.current = undefined
        return
      }

      if (
        prevDraggingIdRef.current === draggingBlockId &&
        dragOffsetRef.current
      )
        return

      const blockCoordinates =
        getBlockCoordinates(draggingBlockId) ??
        typebot?.blocks.find((block) => block.id === draggingBlockId)
          ?.graphCoordinates

      if (!blockCoordinates) return

      const graphPosition = viewportStore.getLive()

      const mouseWorld = {
        x: (lastMousePosRef.current.x - graphPosition.x) / graphPosition.scale,
        y: (lastMousePosRef.current.y - graphPosition.y) / graphPosition.scale,
      }

      dragOffsetRef.current = {
        x: mouseWorld.x - blockCoordinates.x,
        y: mouseWorld.y - blockCoordinates.y,
      }
      prevDraggingIdRef.current = draggingBlockId
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [draggingBlockId, typebot?.blocks])

    useEffect(() => {
      editorContainerRef.current = document.getElementById(
        'editor-container'
      ) as HTMLDivElement
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    useEffect(() => {
      viewportStore.setContainerOffsetGetter(() => {
        if (!graphContainerRef.current) return { x: 0, y: 0 }

        const { top, left } = graphContainerRef.current.getBoundingClientRect()

        return { x: left, y: top }
      })
      // The container exists now: whoever depends on its size (which blocks
      // are on screen) can compute for the first time.
      viewportStore.settle(true)
    }, [viewportStore])

    const handleEventListeners = (e: any): void => {
      const event = e.data || e.data.name || ''
      if (event === 'backClick') {
        goToBegining()
      }
    }

    const zoom = useThrottledCallback(
      useCallback(
        (delta = zoomButtonsScaleStep, mousePosition?: Coordinates) => {
          const { x: mouseX, y } = mousePosition ?? { x: 800, y: 500 }

          const mouseY = y - headerHeight

          const graphPosition = viewportStore.getLive()

          let scale = graphPosition.scale + delta

          if (
            (scale >= maxScale && graphPosition.scale === maxScale) ||
            (scale <= minScale && graphPosition.scale === minScale)
          )
            return

          scale =
            scale >= maxScale ? maxScale : scale <= minScale ? minScale : scale

          const xs = (mouseX - graphPosition.x) / graphPosition.scale

          const ys = (mouseY - graphPosition.y) / graphPosition.scale

          setGraphPosition({
            ...graphPosition,
            x: mouseX - xs * scale,
            y: mouseY - ys * scale,
            scale,
          })
        },
        [viewportStore, setGraphPosition]
      ),
      50
    )

    const handleMouseWheel = useCallback(
      (e: WheelEvent) => {
        e.preventDefault()

        const isPinchingTrackpad = e.ctrlKey

        if (isPinchingTrackpad) {
          zoom((e.deltaY > 0 ? -1 : 1) * zoomButtonsScaleStep, {
            x: e.clientX,
            y: e.clientY,
          })
          return
        }

        setGraphPosition((prev) => {
          const nextPosition = {
            ...prev,
            x: prev.x - e.deltaX,
            y: prev.y - e.deltaY,
          }

          if (draggingBlockId && lastMousePosRef.current && dragOffsetRef.current) {
            const mouseWorldAfter = {
              x: (lastMousePosRef.current.x - nextPosition.x) / prev.scale,
              y: (lastMousePosRef.current.y - nextPosition.y) / prev.scale,
            }

            updateBlockCoordinates(draggingBlockId, {
              x: mouseWorldAfter.x - dragOffsetRef.current.x,
              y: mouseWorldAfter.y - dragOffsetRef.current.y,
            })
          }

          return nextPosition
        })
      },
      [draggingBlockId, updateBlockCoordinates, zoom, setGraphPosition]
    )

    const handleMouseUp = useCallback(
      (e: MouseEvent) => {
        setIsMovingBoard(false)
        if (!typebot) return

        if (draggedItem) setDraggedItem(undefined)

        if (!draggedStep && !draggedStepType) return

        const coordinates = projectMouse(
          { x: e.clientX, y: e.clientY },
          viewportStore.getLive()
        )

        const id = cuid()

        updateBlockCoordinates(id, coordinates)

        createBlock({
          id,
          ...coordinates,
          step: draggedStep ?? (draggedStepType as DraggableStepType),
          indices: { blockIndex: typebot.blocks.length, stepIndex: 0 },
        })

        setDraggedStep(undefined)

        setDraggedStepType(undefined)
      },
      [
        typebot,
        draggedItem,
        draggedStep,
        draggedStepType,
        viewportStore,
        updateBlockCoordinates,
        createBlock,
      ]
    )

    const handleCaptureMouseDown = (
      e: MouseEvent & { target: HTMLElement }
    ) => {
      const isRightClick = e.button === 2
      let elementId = e?.target?.id || e?.target?.parentElement?.id

      if (e?.target?.children && e?.target?.children[2] && !elementId)
        elementId = e?.target?.children[2]?.id

      if (isRightClick) e.stopPropagation()
      if (
        !isRightClick &&
        hideEdgesOn.some((id) => elementId?.startsWith(id))
      ) {
        setIsMovingBoard(true)
      }
    }

    const handleClick = () => {
      setOpenedStepId(undefined)

      setPreviewingEdge(undefined)
    }

    const onDrag = (_: DraggableEvent, draggableData: DraggableData) => {
      const { deltaX, deltaY } = draggableData


      setGraphPosition((prev) => ({
        ...prev,
        x: prev.x + deltaX,
        y: prev.y + deltaY,
      }))
    }

    const handleMouseMove = (e: MouseEvent) => {
      lastMousePosRef.current = { x: e.clientX, y: e.clientY }

      if (draggingBlockId && dragOffsetRef.current) {
        const graphPosition = viewportStore.getLive()

        const mouseWorld = {
          x: (e.clientX - graphPosition.x) / graphPosition.scale,
          y: (e.clientY - graphPosition.y) / graphPosition.scale,
        }

        updateBlockCoordinates(draggingBlockId, {
          x: mouseWorld.x - dragOffsetRef.current.x,
          y: mouseWorld.y - dragOffsetRef.current.y,
        })
      }

      if (!getConnectingIds())
        return autoMoveDirection ? setAutoMoveDirection(undefined) : undefined

      if (e.clientX <= 50) return setAutoMoveDirection('left')

      if (e.clientY <= 50 + headerHeight) return setAutoMoveDirection('top')

      if (e.clientX >= window.innerWidth - 50)
        return setAutoMoveDirection('right')

      if (e.clientY >= window.innerHeight - 50)
        return setAutoMoveDirection('bottom')

      setAutoMoveDirection(undefined)
    }

    useEventListener(() => graphContainerRef.current, 'wheel', handleMouseWheel)

    useEventListener(
      () => graphContainerRef.current,
      'mousedown',
      handleCaptureMouseDown,
      {
        capture: true,
      }
    )

    useEventListener(() => graphContainerRef.current, 'mouseup', handleMouseUp)

    useEventListener(() => editorContainerRef.current, 'click', handleClick)

    useEventListener(window, 'mousemove', handleMouseMove)

    const draggingStep = draggedStep || draggedStepType

    return (
      <DraggableCore onDrag={onDrag} enableUserSelectHack={false}>
        <Flex
          ref={graphContainerRef}
          position="relative"
          {...props}
          background={draggingStep || isMovingBoard ? 'gray.200' : '#ffffff'}
          backgroundImage="radial-gradient(#c6d0e1 1px, transparent 0)"
          backgroundSize="40px 40px"
          backgroundPosition="-19px -19px"
          cursor={isMovingBoard ? 'grabbing' : 'grab'}
        >
          <ZoomButtons
            onZoomIn={() => zoom(zoomButtonsScaleStep)}
            onZoomOut={() => zoom(-zoomButtonsScaleStep)}
          />

          <Stack
            pos="fixed"
            top={`calc(${headerHeight}px + 150px)`}
            right="40px"
            bgColor="white"
            rounded="md"
            zIndex={1}
            spacing="0"
            shadow="lg"
          >
            <Tooltip label="Desfazer">
              <IconButton
                display={['none', 'flex']}
                icon={<UndoIcon />}
                size="sm"
                aria-label="Undo"
                onClick={undo}
                isDisabled={!canUndo}
              />
            </Tooltip>

            <Tooltip label="Refazer">
              <IconButton
                display={['none', 'flex']}
                icon={<RedoIcon />}
                size="sm"
                aria-label="Redo"
                onClick={redo}
                isDisabled={!canRedo}
              />
            </Tooltip>
          </Stack>

          <Flex
            id="graph-content"
            ref={graphContentRef}
            flex="1"
            w="full"
            h="full"
            position="absolute"
            // No `transform` here: it is written by the viewport store
            // subscription above, and React must not overwrite it.
            style={{
              transition: draggingBlockId || isMovingBoard ? '0s' : '0.1s',
            }}
            willChange="transform"
            transformOrigin="0px 0px 0px"
          >
            <GraphContent
              graphContainerRef={graphContainerRef}
              answersCounts={answersCounts}
              onUnlockProPlanClick={onUnlockProPlanClick}
            />
          </Flex>
        </Flex>
      </DraggableCore>
    )
  }
)

const projectMouse = (
  mouseCoordinates: Coordinates,
  graphPosition: Coordinates & { scale: number }
) => ({
  x:
    (mouseCoordinates.x -
      graphPosition.x -
      blockWidth / (3 / graphPosition.scale)) /
    graphPosition.scale,
  y:
    (mouseCoordinates.y -
      graphPosition.y -
      (headerHeight + 20 * graphPosition.scale)) /
    graphPosition.scale,
})

const useAutoMoveBoard = (
  autoMoveDirection: 'top' | 'right' | 'bottom' | 'left' | undefined,
  setGraphPosition: ViewportStore['setLive']
) =>
  useEffect(() => {
    if (!autoMoveDirection) return
    const interval = setInterval(() => {
      setGraphPosition((prev) => ({
        ...prev,
        x:
          autoMoveDirection === 'right'
            ? prev.x - 5
            : autoMoveDirection === 'left'
              ? prev.x + 5
              : prev.x,
        y:
          autoMoveDirection === 'bottom'
            ? prev.y - 5
            : autoMoveDirection === 'top'
              ? prev.y + 5
              : prev.y,
      }))
    }, 5)

    return () => {
      clearInterval(interval)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoMoveDirection])
