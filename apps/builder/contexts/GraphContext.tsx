import { Block, Edge, IdMap, Source, Step, Target } from 'models'
import {
  createContext,
  Dispatch,
  MutableRefObject,
  ReactNode,
  SetStateAction,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { useGetTypebot } from './TypebotContext'

export const stubLength = 20
export const blockWidth = 300
export const blockAnchorsOffset = {
  left: {
    x: 0,
    y: 20,
  },
  top: {
    x: blockWidth / 2,
    y: 0,
  },
  right: {
    x: blockWidth,
    y: 20,
  },
}

export type Coordinates = { x: number; y: number }

type Position = Coordinates & { scale: number }

export type Anchor = {
  coordinates: Coordinates
}

export type Node = Omit<Block, 'steps'> & {
  steps: (Step & {
    sourceAnchorsPosition: { left: Coordinates; right: Coordinates }
  })[]
}

export const graphPositionDefaultValue = { x: 400, y: 100, scale: 1 }

export type ConnectingIds = {
  source: Source
  target?: Target
}

type StepId = string
type ButtonId = string
export type Endpoint = {
  id: StepId | ButtonId
  ref: MutableRefObject<HTMLDivElement | null>
}

export type BlocksCoordinates = IdMap<Coordinates>

type CoordinatesListener = () => void

export class CoordinatesStore {
  private coordinates: BlocksCoordinates = {}
  private listeners = new Set<CoordinatesListener>()
  private ready = false
  private pendingFrame: number | null = null

  getSnapshot = (): BlocksCoordinates => this.coordinates

  getBlock = (blockId?: string): Coordinates | undefined =>
    blockId ? this.coordinates[blockId] : undefined

  isReady = (): boolean => this.ready

  subscribe = (listener: CoordinatesListener): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private emit() {
    this.listeners.forEach((listener) => listener())
  }

  setAll = (coordinates: BlocksCoordinates) => {
    if (this.pendingFrame !== null) {
      cancelAnimationFrame(this.pendingFrame)
      this.pendingFrame = null
    }
    this.coordinates = coordinates
    this.ready = true
    this.emit()
  }

  update = (blockId: string, newCoord: Coordinates) => {
    const current = this.coordinates[blockId]
    if (current && current.x === newCoord.x && current.y === newCoord.y) return
    this.coordinates = { ...this.coordinates, [blockId]: newCoord }

    if (this.pendingFrame === null) {
      this.pendingFrame = requestAnimationFrame(() => {
        this.pendingFrame = null
        this.emit()
      })
    }
  }

  dispose = () => {
    if (this.pendingFrame !== null) {
      cancelAnimationFrame(this.pendingFrame)
      this.pendingFrame = null
    }
  }
}

/**
 * What the user is doing on the board right now. Kept outside React state on
 * purpose: as context state, every change (a click, a drag starting, the
 * pointer entering a block while drawing an edge) re-rendered every mounted
 * block, step and edge. Components read it through useGraphInteraction with a
 * selector and re-render only when their own answer changes.
 */
export type GraphInteractionState = {
  connectingIds: ConnectingIds | null
  previewingEdge?: Edge
  openedStepId?: string
  focusedBlockId?: string
  draggingBlockId?: string
}

type StoreListener = () => void

export class GraphInteractionStore {
  private state: GraphInteractionState = { connectingIds: null }
  private listeners = new Set<StoreListener>()

  getState = (): GraphInteractionState => this.state

  subscribe = (listener: StoreListener): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  set = <K extends keyof GraphInteractionState>(
    key: K,
    update: SetStateAction<GraphInteractionState[K]>
  ) => {
    const previous = this.state[key]
    const next =
      typeof update === 'function'
        ? (
            update as (
              previous: GraphInteractionState[K]
            ) => GraphInteractionState[K]
          )(previous)
        : update
    if (Object.is(previous, next)) return
    this.state = { ...this.state, [key]: next }
    this.listeners.forEach((listener) => listener())
  }
}

type EndpointKind = 'source' | 'target'

/** Edges attach 14 px below the top of a connector. */
const ENDPOINT_ANCHOR_Y = 14

const endpointKey = (kind: EndpointKind, id: string) => `${kind}:${id}`

const findBlockElement = (element: HTMLElement | null) =>
  element?.closest<HTMLElement>('[id^="block-node-"]') ?? null

/**
 * Where each connector sits inside its block: the vertical distance from the
 * top of the block to the point an edge attaches to, in board units.
 *
 * That distance does not depend on where the board is or how far it is zoomed,
 * so it is measured when the inside of a block changes and never because the
 * board moved. An edge subscribes to its own two connectors and re-renders
 * only when one of them actually moves.
 *
 * A block is measured again when:
 *   - one of its connectors mounts (in a microtask, once per burst);
 *   - its size changes (ResizeObserver);
 *   - it asks to (measureBlock, after it renders with new content);
 *   - measureAll is called.
 *
 * The last known distance is kept after a connector unmounts, so edges to
 * blocks that left the screen stay where they were.
 */
export class EndpointsStore {
  private registered = new Map<string, Endpoint[]>()
  private offsets = new Map<string, number>()
  private listeners = new Map<string, Set<StoreListener>>()
  private keysByBlock = new Map<HTMLElement, Set<string>>()
  private blockByKey = new Map<string, HTMLElement>()
  private pending = new Set<string>()
  private flushQueued = false
  private resizeObserver =
    typeof ResizeObserver === 'undefined'
      ? undefined
      : new ResizeObserver((entries) =>
          entries.forEach((entry) =>
            this.measureBlock(entry.target as HTMLElement)
          )
        )

  getOffset = (kind: EndpointKind, id?: string): number | undefined =>
    id ? this.offsets.get(endpointKey(kind, id)) : undefined

  subscribe = (
    kind: EndpointKind,
    id: string | undefined,
    listener: StoreListener
  ): (() => void) => {
    if (!id) return () => undefined
    const key = endpointKey(kind, id)
    const listeners = this.listeners.get(key) ?? new Set<StoreListener>()
    listeners.add(listener)
    this.listeners.set(key, listeners)
    return () => {
      listeners.delete(listener)
      if (listeners.size === 0) this.listeners.delete(key)
    }
  }

  add = (kind: EndpointKind, endpoint: Endpoint) => {
    const key = endpointKey(kind, endpoint.id)
    const registered = this.registered.get(key)
    if (registered) registered.push(endpoint)
    else this.registered.set(key, [endpoint])
    this.measureLater(key)
  }

  /** Without `ref`, forgets every connector registered under the id. */
  remove = (kind: EndpointKind, id: string, ref?: Endpoint['ref']) => {
    const key = endpointKey(kind, id)
    const registered = this.registered.get(key)
    if (!registered) return
    const remaining = ref ? registered.filter((e) => e.ref !== ref) : []
    if (remaining.length === registered.length) return
    if (remaining.length > 0) {
      // Another connector answers for this id now.
      this.registered.set(key, remaining)
      this.measureLater(key)
      return
    }
    this.registered.delete(key)
    this.pending.delete(key)
    this.detachFromBlock(key)
  }

  /** Measures every connector of a block. */
  measureBlock = (blockElement: HTMLElement | null) => {
    if (!blockElement) return
    const keys = this.keysByBlock.get(blockElement)
    if (!keys || keys.size === 0) return
    this.measureKeys(blockElement, keys)
  }

  measureAll = () => {
    this.registered.forEach((_, key) => this.pending.add(key))
    this.flush()
  }

  dispose = () => this.resizeObserver?.disconnect()

  private measureLater(key: string) {
    this.pending.add(key)
    if (this.flushQueued) return
    this.flushQueued = true
    queueMicrotask(this.flush)
  }

  private flush = () => {
    this.flushQueued = false
    const keysByBlock = new Map<HTMLElement, string[]>()
    this.pending.forEach((key) => {
      const blockElement = findBlockElement(this.elementOf(key))
      if (!blockElement) return
      this.attachToBlock(key, blockElement)
      const keys = keysByBlock.get(blockElement)
      if (keys) keys.push(key)
      else keysByBlock.set(blockElement, [key])
    })
    this.pending.clear()
    keysByBlock.forEach((keys, blockElement) =>
      this.measureKeys(blockElement, keys)
    )
  }

  private elementOf(key: string) {
    const registered = this.registered.get(key)
    // The connector registered last answers for the id.
    return registered?.[registered.length - 1]?.ref.current ?? null
  }

  private measureKeys(blockElement: HTMLElement, keys: Iterable<string>) {
    const blockRect = blockElement.getBoundingClientRect()
    // Both rectangles are read in the same frame, so the position of the
    // board cancels out; dividing by the scale the block is drawn at (even in
    // the middle of a zoom transition) gives board units.
    const layoutWidth =
      parseFloat(getComputedStyle(blockElement).width) ||
      blockElement.offsetWidth
    if (!layoutWidth || !blockRect.width) return
    const scale = blockRect.width / layoutWidth

    const changed: string[] = []
    for (const key of keys) {
      const element = this.elementOf(key)
      if (!element || !blockElement.contains(element)) continue
      const offset =
        (element.getBoundingClientRect().top - blockRect.top) / scale +
        ENDPOINT_ANCHOR_Y
      const previous = this.offsets.get(key)
      if (previous !== undefined && Math.abs(previous - offset) < 0.25) continue
      this.offsets.set(key, offset)
      changed.push(key)
    }
    changed.forEach((key) =>
      this.listeners.get(key)?.forEach((listener) => listener())
    )
  }

  private attachToBlock(key: string, blockElement: HTMLElement) {
    const current = this.blockByKey.get(key)
    if (current === blockElement) return
    if (current) this.detachFromBlock(key)
    this.blockByKey.set(key, blockElement)
    const keys = this.keysByBlock.get(blockElement)
    if (keys) keys.add(key)
    else {
      this.keysByBlock.set(blockElement, new Set([key]))
      this.resizeObserver?.observe(blockElement)
    }
  }

  private detachFromBlock(key: string) {
    const blockElement = this.blockByKey.get(key)
    if (!blockElement) return
    this.blockByKey.delete(key)
    const keys = this.keysByBlock.get(blockElement)
    if (!keys) return
    keys.delete(key)
    if (keys.size > 0) return
    this.keysByBlock.delete(blockElement)
    this.resizeObserver?.unobserve(blockElement)
  }
}

/** How long the board must stand still before the rest of it catches up. */
const VIEWPORT_SETTLE_DELAY = 200

/**
 * Where the board is (pan and zoom).
 *
 * It has two values on purpose:
 *
 * - `live` changes on every wheel or drag event. Nothing in React reads it:
 *   the Graph writes it straight to the board element, so moving the board
 *   costs no render.
 * - `settled` is what the rest of the board reads (which blocks are on
 *   screen, where edges attach). It follows `live` once the board has stood
 *   still for VIEWPORT_SETTLE_DELAY, or at once when the board is moved by
 *   code (centre on a block, go to the start).
 *
 * `settled` is in window coordinates and `live` in the coordinates of the
 * board container; `getContainerOffset` converts between the two.
 */
export class ViewportStore {
  private live: Position = graphPositionDefaultValue
  private settled: Position = graphPositionDefaultValue
  private liveListeners = new Set<StoreListener>()
  private settledListeners = new Set<StoreListener>()
  private settleTimer: ReturnType<typeof setTimeout> | null = null
  private getContainerOffset: () => Coordinates = () => ({ x: 0, y: 0 })

  getLive = (): Position => this.live

  getSettled = (): Position => this.settled

  /** The live position in window coordinates, for event handlers. */
  getLiveInWindow = (): Position => {
    const offset = this.getContainerOffset()
    return {
      x: this.live.x + offset.x,
      y: this.live.y + offset.y,
      scale: this.live.scale,
    }
  }

  subscribeLive = (listener: StoreListener): (() => void) => {
    this.liveListeners.add(listener)
    return () => {
      this.liveListeners.delete(listener)
    }
  }

  subscribeSettled = (listener: StoreListener): (() => void) => {
    this.settledListeners.add(listener)
    return () => {
      this.settledListeners.delete(listener)
    }
  }

  setContainerOffsetGetter = (getOffset: () => Coordinates) => {
    this.getContainerOffset = getOffset
  }

  /** The user is moving the board: cheap, and settles after a pause. */
  setLive = (update: SetStateAction<Position>) => {
    const next = typeof update === 'function' ? update(this.live) : update
    if (
      next.x === this.live.x &&
      next.y === this.live.y &&
      next.scale === this.live.scale
    )
      return
    this.live = next
    this.liveListeners.forEach((listener) => listener())
    this.settleLater()
  }

  /** Code is moving the board: everything follows at once. */
  setSettled = (update: SetStateAction<Position>) => {
    const next = typeof update === 'function' ? update(this.settled) : update
    this.cancelSettle()
    const offset = this.getContainerOffset()
    this.settled = next
    this.live = { x: next.x - offset.x, y: next.y - offset.y, scale: next.scale }
    this.liveListeners.forEach((listener) => listener())
    this.settledListeners.forEach((listener) => listener())
  }

  /**
   * Makes `settled` catch up with `live` now. With `force`, its readers are
   * told even if the position is the same (the board container just mounted
   * and they have to compute against it for the first time).
   */
  settle = (force = false) => {
    this.cancelSettle()
    const next = this.getLiveInWindow()
    if (
      !force &&
      next.x === this.settled.x &&
      next.y === this.settled.y &&
      next.scale === this.settled.scale
    )
      return
    this.settled = next
    this.settledListeners.forEach((listener) => listener())
  }

  dispose = () => this.cancelSettle()

  private settleLater() {
    this.cancelSettle()
    this.settleTimer = setTimeout(() => this.settle(), VIEWPORT_SETTLE_DELAY)
  }

  private cancelSettle() {
    if (this.settleTimer === null) return
    clearTimeout(this.settleTimer)
    this.settleTimer = null
  }
}

// Everything in this context is stable for the life of the board (actions,
// getters and stores), so reading it never causes a re-render. State that
// changes while the board is used lives in the stores and is read through
// useGraphInteraction, useEndpointOffset and the coordinates hooks.
const graphContext = createContext<{
  updateBlockCoordinates: (blockId: string, newCoord: Coordinates) => void
  goToBegining: () => void
  /** Where the board is right now, without subscribing (for event handlers). */
  getGraphPosition: () => Position
  /** Moves the board from code: everything follows at once. */
  setGraphPosition: Dispatch<SetStateAction<Position>>
  viewportStore: ViewportStore
  /** Reads the edge being drawn without subscribing (for event handlers). */
  getConnectingIds: () => ConnectingIds | null
  setConnectingIds: Dispatch<SetStateAction<ConnectingIds | null>>
  setPreviewingEdge: Dispatch<SetStateAction<Edge | undefined>>
  addSourceEndpoint: (endpoint: Endpoint) => void
  removeSourceEndpoint: (id: string, ref?: Endpoint['ref']) => void
  addTargetEndpoint: (endpoint: Endpoint) => void
  removeTargetEndpoint: (id: string, ref?: Endpoint['ref']) => void
  setOpenedStepId: Dispatch<SetStateAction<string | undefined>>
  isReadOnly: boolean
  setFocusedBlockId: Dispatch<SetStateAction<string | undefined>>
  setDraggingBlockId: Dispatch<SetStateAction<string | undefined>>
  interactionStore: GraphInteractionStore
  endpointsStore: EndpointsStore
  // eslint-disable-next-line @typescript-eslint/ban-ts-comment
  //@ts-ignore
  coordinatesStore: CoordinatesStore
  getBlockCoordinates: (blockId?: string) => Coordinates | undefined
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
}>({})

export const GraphProvider = ({
  children,
  blocks,
  isReadOnly = false,
}: {
  children: ReactNode
  blocks: Block[]
  isReadOnly?: boolean
}) => {
  const [viewportStore] = useState(() => new ViewportStore())
  const getGraphPosition = viewportStore.getLiveInWindow
  const setGraphPosition = viewportStore.setSettled
  const [interactionStore] = useState(() => new GraphInteractionStore())
  const [endpointsStore] = useState(() => new EndpointsStore())
  const coordinatesStoreRef = useRef<CoordinatesStore>()
  if (!coordinatesStoreRef.current)
    coordinatesStoreRef.current = new CoordinatesStore()
  const coordinatesStore = coordinatesStoreRef.current
  const goToBeginingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const getTypebot = useGetTypebot()
  // The blocks this provider was given, for goToBegining: read at call time
  // so the function (and with it the whole context value) stays stable when
  // the typebot is edited.
  const blocksRef = useRef(blocks)
  blocksRef.current = blocks

  useEffect(() => {
    coordinatesStore.setAll(
      Object.fromEntries(
        blocks.map((block) => [block.id, block.graphCoordinates])
      )
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blocks])

  useEffect(() => {
    return () => {
      if (goToBeginingTimerRef.current) clearTimeout(goToBeginingTimerRef.current)
      coordinatesStoreRef.current?.dispose()
      viewportStore.dispose()
      endpointsStore.dispose()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const actions = useMemo(
    () => ({
      getConnectingIds: () => interactionStore.getState().connectingIds,
      setConnectingIds: (update: SetStateAction<ConnectingIds | null>) =>
        interactionStore.set('connectingIds', update),
      setPreviewingEdge: (update: SetStateAction<Edge | undefined>) =>
        interactionStore.set('previewingEdge', update),
      setOpenedStepId: (update: SetStateAction<string | undefined>) =>
        interactionStore.set('openedStepId', update),
      setFocusedBlockId: (update: SetStateAction<string | undefined>) =>
        interactionStore.set('focusedBlockId', update),
      setDraggingBlockId: (update: SetStateAction<string | undefined>) =>
        interactionStore.set('draggingBlockId', update),
      addSourceEndpoint: (endpoint: Endpoint) =>
        endpointsStore.add('source', endpoint),
      removeSourceEndpoint: (id: string, ref?: Endpoint['ref']) =>
        endpointsStore.remove('source', id, ref),
      addTargetEndpoint: (endpoint: Endpoint) =>
        endpointsStore.add('target', endpoint),
      removeTargetEndpoint: (id: string, ref?: Endpoint['ref']) =>
        endpointsStore.remove('target', id, ref),
    }),
    [interactionStore, endpointsStore]
  )

  const updateBlockCoordinates = useCallback(
    (blockId: string, newCoord: Coordinates) =>
      coordinatesStore.update(blockId, newCoord),
    [coordinatesStore]
  )

  const getBlockCoordinates = useCallback(
    (blockId?: string) => coordinatesStore.getBlock(blockId),
    [coordinatesStore]
  )

  const goToBegining = useCallback(() => {
    const currentBlocks = getTypebot()?.blocks ?? blocksRef.current
    const stepStart = currentBlocks.find((block) =>
      block.steps.find((step) => step.type === 'start')
    )
    if (stepStart === undefined) return
    const graphCoordinates = stepStart.graphCoordinates
    const centerX = window.innerWidth / 2
    const centerY = window.innerHeight / 2
    const averageSizeCard = 315

    if (goToBeginingTimerRef.current) clearTimeout(goToBeginingTimerRef.current)
    goToBeginingTimerRef.current = setTimeout(() => {
      goToBeginingTimerRef.current = null
      setGraphPosition((prev) => {
        let calcX = centerX - averageSizeCard / 2 - graphCoordinates.x
        let calcY = centerY - averageSizeCard / 2 - graphCoordinates.y

        if (prev.x === calcX && prev.y === calcY) {
          calcX = calcX + 1
          calcY = calcY + 1
        }

        return { x: calcX, y: calcY, scale: 1 }
      })
    }, 300)
  }, [getTypebot, setGraphPosition])

  const contextValue = useMemo(
    () => ({
      ...actions,
      goToBegining,
      getGraphPosition,
      setGraphPosition,
      viewportStore,
      interactionStore,
      endpointsStore,
      coordinatesStore,
      updateBlockCoordinates,
      getBlockCoordinates,
      isReadOnly,
    }),
    [
      actions,
      goToBegining,
      getGraphPosition,
      setGraphPosition,
      viewportStore,
      interactionStore,
      endpointsStore,
      coordinatesStore,
      updateBlockCoordinates,
      getBlockCoordinates,
      isReadOnly,
    ]
  )

  return (
    <graphContext.Provider value={contextValue}>{children}</graphContext.Provider>
  )
}

export const useGraph = () => useContext(graphContext)

/**
 * The settled position of the board: re-renders the component when the board
 * stops moving, not while it moves. See ViewportStore.
 */
export const useGraphPosition = () => {
  const { viewportStore } = useContext(graphContext)
  const graphPosition = useSyncExternalStore(
    viewportStore.subscribeSettled,
    viewportStore.getSettled,
    viewportStore.getSettled
  )
  return { graphPosition, setGraphPosition: viewportStore.setSettled }
}

/** For components that move the board but never read where it is. */
export const useSetGraphPosition = () =>
  useContext(graphContext).setGraphPosition

/**
 * Reads the interaction state through a selector; the component re-renders
 * only when the selected value changes. Select a primitive or a value taken
 * straight from the state (never a new object), e.g.
 *
 *   const isDragging = useGraphInteraction((s) => s.draggingBlockId === id)
 */
export const useGraphInteraction = <T,>(
  selector: (state: GraphInteractionState) => T
): T => {
  const { interactionStore } = useContext(graphContext)
  const getSnapshot = () => selector(interactionStore.getState())
  return useSyncExternalStore(
    interactionStore.subscribe,
    getSnapshot,
    getSnapshot
  )
}

/**
 * How far below the top of its block a connector sits, in board units, or
 * undefined if it was never measured. Re-renders the component only when that
 * connector moves inside its block. See EndpointsStore.
 */
export const useEndpointOffset = (kind: 'source' | 'target', id?: string) => {
  const { endpointsStore } = useContext(graphContext)
  const subscribe = useCallback(
    (listener: () => void) => endpointsStore.subscribe(kind, id, listener),
    [endpointsStore, kind, id]
  )
  const getSnapshot = () => endpointsStore.getOffset(kind, id)
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

export const useBlockCoordinates = (blockId?: string) => {
  const { coordinatesStore } = useContext(graphContext)
  const getSnapshot = useCallback(
    () => coordinatesStore.getBlock(blockId),
    [coordinatesStore, blockId]
  )
  return useSyncExternalStore(
    coordinatesStore.subscribe,
    getSnapshot,
    getSnapshot
  )
}

export const useAllBlocksCoordinates = (): BlocksCoordinates => {
  const { coordinatesStore } = useContext(graphContext)
  return useSyncExternalStore(
    coordinatesStore.subscribe,
    coordinatesStore.getSnapshot,
    coordinatesStore.getSnapshot
  )
}

export const useCoordinatesReady = (): boolean => {
  const { coordinatesStore } = useContext(graphContext)
  return useSyncExternalStore(
    coordinatesStore.subscribe,
    coordinatesStore.isReady,
    coordinatesStore.isReady
  )
}
