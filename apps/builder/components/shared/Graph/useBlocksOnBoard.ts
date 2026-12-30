import { Block } from 'models'
import {
  startTransition,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'

/**
 * Which blocks are mounted on the board.
 *
 * The board only mounts the blocks near the screen, and mounting is the
 * expensive part of navigating: the commit that inserts blocks and lays them
 * out cannot be interrupted, so a screenful mounted at once is one long frame
 * (about 150 ms for 30 blocks on a slow machine, which is what panning at 20%
 * zoom cost). Here the mounted blocks follow the wanted ones a few per frame,
 * nearest to the centre of the screen first, rendered at low priority.
 *
 * How many per frame is learnt from the frames themselves: more while they
 * keep the pace of the screen, fewer as soon as one is dropped. A fast
 * machine fills the screen quickly and a slow one stays smooth.
 */

const START_BATCH = 2
const MIN_BATCH = 1
const MAX_BATCH = 16
/** Blocks leaving the board are cheaper than blocks entering it. */
const UNMOUNT_PER_MOUNT = 3
/** A frame longer than this missed one screen refresh (16.7 ms at 60 Hz). */
const DROPPED_ONE_FRAME = 20
/** Longer than this missed two or more: visible as a hitch. */
const DROPPED_FRAMES = 40
/** Steps in a row without a dropped frame before trying a larger batch. */
const CLEAN_STEPS_TO_GROW = 4
/** A gap this long is the tab coming back from the background, not a frame. */
const NOT_A_FRAME = 500

const NO_BLOCKS: ReadonlySet<string> = new Set()

const isUpToDate = (rendered: ReadonlySet<string>, wanted: Block[]) =>
  rendered.size === wanted.length &&
  wanted.every((block) => rendered.has(block.id))

/** One step from the blocks on the board towards the ones that should be. */
const stepTowards = (
  rendered: ReadonlySet<string>,
  wanted: Block[],
  distanceToCentre: (block: Block) => number,
  batch: number
): ReadonlySet<string> => {
  const wantedIds = new Set(wanted.map((block) => block.id))
  const next = new Set(rendered)

  let removed = 0
  rendered.forEach((id) => {
    if (removed === batch * UNMOUNT_PER_MOUNT || wantedIds.has(id)) return
    next.delete(id)
    removed++
  })

  wanted
    .filter((block) => !rendered.has(block.id))
    .sort((a, b) => distanceToCentre(a) - distanceToCentre(b))
    .slice(0, batch)
    .forEach((block) => next.add(block.id))

  return next
}

type Options = {
  /** Screen distance from a block to the centre of the board's window. */
  distanceToCentre: (block: Block) => number
  /** Board lab only: a fixed number of blocks per frame. */
  fixedBatch?: number
}

export const useBlocksOnBoard = (
  wanted: Block[],
  { distanceToCentre, fixedBatch }: Options
): ReadonlySet<string> => {
  const [rendered, setRendered] = useState(NO_BLOCKS)

  const batch = useRef(fixedBatch ?? START_BATCH)
  const cleanSteps = useRef(0)
  // What the frame loop below reads: always the latest, without restarting it.
  const latest = useRef({ wanted, distanceToCentre })
  const committed = useRef(rendered)

  useLayoutEffect(() => {
    latest.current = { wanted, distanceToCentre }
    committed.current = rendered
  })

  const isPending = !isUpToDate(rendered, wanted)

  useEffect(() => {
    if (!isPending) return

    let frame = 0
    let previousTick: number | undefined
    let worstFrame = 0
    // The blocks that were on the board when the current step was requested:
    // the step has landed once they are no longer the committed ones.
    let steppingFrom: ReadonlySet<string> | undefined

    const learn = () => {
      if (fixedBatch) return
      if (worstFrame > DROPPED_FRAMES) {
        batch.current = Math.max(MIN_BATCH, Math.floor(batch.current / 2))
        cleanSteps.current = 0
      } else if (worstFrame > DROPPED_ONE_FRAME) {
        batch.current = Math.max(MIN_BATCH, batch.current - 1)
        cleanSteps.current = 0
      } else if (++cleanSteps.current >= CLEAN_STEPS_TO_GROW) {
        batch.current = Math.min(MAX_BATCH, batch.current + 1)
        cleanSteps.current = 0
      }
    }

    const tick = (now: number) => {
      frame = requestAnimationFrame(tick)

      if (previousTick !== undefined && now - previousTick < NOT_A_FRAME)
        worstFrame = Math.max(worstFrame, now - previousTick)
      previousTick = now

      if (steppingFrom) {
        // Still being rendered: one step at a time.
        if (committed.current === steppingFrom) return
        learn()
      }
      worstFrame = 0

      if (isUpToDate(committed.current, latest.current.wanted)) {
        steppingFrom = undefined
        return
      }

      steppingFrom = committed.current
      startTransition(() =>
        setRendered((current) =>
          stepTowards(
            current,
            latest.current.wanted,
            latest.current.distanceToCentre,
            batch.current
          )
        )
      )
    }

    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [isPending, fixedBatch])

  return rendered
}
