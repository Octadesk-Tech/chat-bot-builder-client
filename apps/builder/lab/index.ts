import { installLabNetwork, LabRequest } from './network'
import {
  createFrameRecorder,
  createReactRecorder,
  FrameReport,
  ReactReport,
} from './perf'

/**
 * Board lab: runs the real editor page against a synthetic typebot, with no
 * backend and no login. Enabled only when the app is built or started with
 * NEXT_PUBLIC_BOARD_LAB=enabled (see `yarn dev:lab`); the flag is inlined at
 * build time, so none of this code runs in regular builds.
 *
 * Open /typebots/lab-<blocks>/edit, e.g. /typebots/lab-300/edit.
 */
export const isBoardLabEnabled = process.env.NEXT_PUBLIC_BOARD_LAB === 'enabled'

export type BoardLab = {
  /** Every request the app made, answered by the in-memory stub. */
  requests: LabRequest[]
  perf: { start: () => void; stop: () => FrameReport }
  react: { reset: () => void; snapshot: () => ReactReport }
  /**
   * For measuring by hand in a browser console: `start()`, use the board,
   * then `stop()` returns both reports.
   */
  start: () => void
  stop: () => { frames: FrameReport; react: ReactReport }
}

declare global {
  interface Window {
    __boardLab?: BoardLab
  }
}

const reactRecorder = createReactRecorder()

export const onBoardLabRender = reactRecorder.onRender

export const setupBoardLab = () => {
  if (typeof window === 'undefined' || window.__boardLab) return

  const requests: LabRequest[] = []
  installLabNetwork(requests)

  const frames = createFrameRecorder()
  window.__boardLab = {
    requests,
    perf: { start: frames.start, stop: frames.stop },
    react: { reset: reactRecorder.reset, snapshot: reactRecorder.snapshot },
    start: () => {
      reactRecorder.reset()
      frames.start()
    },
    stop: () => ({
      frames: frames.stop(),
      react: reactRecorder.snapshot(),
    }),
  }
}
