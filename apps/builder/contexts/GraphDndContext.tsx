import { useEventListener } from '@chakra-ui/react'
import { ButtonItem, DraggableStep, DraggableStepType } from 'models'
import {
  createContext,
  Dispatch,
  ReactNode,
  SetStateAction,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { Coordinates } from './GraphContext'

type BlockInfo = {
  id: string
  ref: React.MutableRefObject<HTMLDivElement | null>
}

// Which block the pointer is over. Kept outside React state on purpose: it
// changes every time the pointer crosses a block edge, and as context state it
// re-rendered every mounted block each time. Components subscribe only to
// "is it my block?" through useMouseOverThisBlock.
const createMouseOverBlockStore = () => {
  let current: BlockInfo | undefined
  const listeners = new Set<() => void>()

  return {
    get: () => current,
    set: (update: SetStateAction<BlockInfo | undefined>) => {
      const next = typeof update === 'function' ? update(current) : update
      if (next === current) return
      current = next
      listeners.forEach((listener) => listener())
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

type MouseOverBlockStore = ReturnType<typeof createMouseOverBlockStore>

type GraphDndActions = {
  setDraggedStepType: Dispatch<SetStateAction<DraggableStepType | undefined>>
  setDraggedStep: Dispatch<SetStateAction<DraggableStep | undefined>>
  setDraggedItem: Dispatch<SetStateAction<ButtonItem | undefined>>
  mouseOverBlockStore: MouseOverBlockStore
  /** Reads the hovered block without subscribing (for event handlers). */
  getMouseOverBlock: () => BlockInfo | undefined
  setMouseOverBlock: Dispatch<SetStateAction<BlockInfo | undefined>>
}

type GraphDndState = {
  draggedStepType?: DraggableStepType
  draggedStep?: DraggableStep
  draggedItem?: ButtonItem
}

// Defaults that work without a provider: the analytics board renders the
// graph read-only, outside GraphDndContext.
const fallbackMouseOverBlockStore = createMouseOverBlockStore()
const fallbackActions: GraphDndActions = {
  setDraggedStepType: () => undefined,
  setDraggedStep: () => undefined,
  setDraggedItem: () => undefined,
  mouseOverBlockStore: fallbackMouseOverBlockStore,
  getMouseOverBlock: fallbackMouseOverBlockStore.get,
  setMouseOverBlock: () => undefined,
}

// The setters and the hover store never change, so components that only act
// (a block reporting that the pointer entered it) do not re-render when a drag
// starts or ends.
const graphDndActionsContext = createContext<GraphDndActions>(fallbackActions)

const graphDndContext = createContext<GraphDndState & GraphDndActions>(
  fallbackActions
)

export type NodePosition = { absolute: Coordinates; relative: Coordinates }

export const GraphDndContext = ({ children }: { children: ReactNode }) => {
  const [draggedStep, setDraggedStep] = useState<DraggableStep>()
  const [draggedStepType, setDraggedStepType] = useState<
    DraggableStepType | undefined
  >()
  const [draggedItem, setDraggedItem] = useState<ButtonItem | undefined>()
  const [mouseOverBlockStore] = useState(createMouseOverBlockStore)

  const actions = useMemo(
    () => ({
      setDraggedStep,
      setDraggedStepType,
      setDraggedItem,
      mouseOverBlockStore,
      getMouseOverBlock: mouseOverBlockStore.get,
      setMouseOverBlock: mouseOverBlockStore.set,
    }),
    [mouseOverBlockStore]
  )

  const value = useMemo(
    () => ({ ...actions, draggedStep, draggedStepType, draggedItem }),
    [actions, draggedStep, draggedStepType, draggedItem]
  )

  return (
    <graphDndActionsContext.Provider value={actions}>
      <graphDndContext.Provider value={value}>
        {children}
      </graphDndContext.Provider>
    </graphDndActionsContext.Provider>
  )
}

/**
 * The hovered block when it is the given one, otherwise undefined. The
 * component re-renders only when the pointer enters or leaves that block.
 */
export const useMouseOverThisBlock = (blockId?: string) => {
  const { mouseOverBlockStore } = useContext(graphDndActionsContext)

  const getSnapshot = useCallback(() => {
    const hovered = mouseOverBlockStore.get()

    return blockId !== undefined && hovered?.id === blockId
      ? hovered
      : undefined
  }, [mouseOverBlockStore, blockId])

  return useSyncExternalStore(
    mouseOverBlockStore.subscribe,
    getSnapshot,
    getSnapshot
  )
}

export const useDragDistance = ({
  ref,
  onDrag,
  distanceTolerance = 20,
  isDisabled = false,
}: {
  ref: React.MutableRefObject<HTMLDivElement | null>
  onDrag: (position: { absolute: Coordinates; relative: Coordinates }) => void
  distanceTolerance?: number
  isDisabled: boolean
}) => {
  const mouseDownPosition = useRef<{
    absolute: Coordinates
    relative: Coordinates
  }>()

  const handleMouseUp = () => {
    if (mouseDownPosition) mouseDownPosition.current = undefined
  }
  useEventListener(window, 'mouseup', handleMouseUp)

  const handleMouseDown = (e: MouseEvent) => {


    const target = e.target as HTMLInputElement
    if (target.inputMode = "text") return
    if (isDisabled || !ref.current) return
    if (ref?.current?.dataset && ref.current.dataset['testid'] !== 'item') e.preventDefault()
    e.stopPropagation()
    const { top, left } = ref.current.getBoundingClientRect()
    mouseDownPosition.current = {
      absolute: { x: e.clientX, y: e.clientY },
      relative: {
        x: e.clientX - left,
        y: e.clientY - top,
      },
    }
  }
  useEventListener(() => ref.current, 'mousedown', handleMouseDown)

  const handleMouseMove = (e: MouseEvent) => {
    if (!mouseDownPosition.current) return
    const { clientX, clientY } = e
    if (
      Math.abs(mouseDownPosition.current.absolute.x - clientX) >
      distanceTolerance ||
      Math.abs(mouseDownPosition.current.absolute.y - clientY) >
      distanceTolerance
    ) {
      e.preventDefault()
      onDrag(mouseDownPosition.current)
    }
  }
  useEventListener(window, 'mousemove', handleMouseMove)
}

export const computeNearestPlaceholderIndex = (
  offsetY: number,
  placeholderRefs: React.MutableRefObject<HTMLDivElement[]>
) => {
  const { closestIndex } = placeholderRefs.current.reduce(
    (prev, elem, index) => {
      const elementTop = elem.getBoundingClientRect().top
      const mouseDistanceFromPlaceholder = Math.abs(offsetY - elementTop)
      return mouseDistanceFromPlaceholder < prev.value
        ? { closestIndex: index, value: mouseDistanceFromPlaceholder }
        : prev
    },
    { closestIndex: 0, value: 999999999999 }
  )
  return closestIndex
}

export const useStepDnd = () => useContext(graphDndContext)

/** Only the setters and getters: never causes a re-render. */
export const useStepDndActions = () => useContext(graphDndActionsContext)
