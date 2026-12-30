import { useTypebot } from 'contexts/TypebotContext'
import React, { memo, useDeferredValue, useMemo } from 'react'
import { AnswersCount } from 'services/analytics'
import { Edges } from './Edges'
import { BlockNode } from './Nodes/BlockNode'
import {
  useGraphInteraction,
  useGraphPosition,
} from 'contexts/GraphContext'
import { isItemVisible } from 'services/graph'
import { Block } from 'models'
import { useBlocksOnBoard } from './useBlocksOnBoard'

// Board lab only (see lab/index.ts). The flag is inlined at build time, so
// these switches are always off in regular builds.
//   ?cull=off  keeps every block mounted instead of mounting and unmounting
//              them as they cross the edge of the screen.
//   ?node=lean draws blocks with the lean prototype (lab/LeanBlockNode);
//              ?node=lean-chakra with its Chakra twin, to compare the two.
//   ?batch=N   mounts N blocks per frame instead of adapting to the machine.
const labParam = (name: string) =>
  process.env.NEXT_PUBLIC_BOARD_LAB === 'enabled' &&
  typeof window !== 'undefined'
    ? new URLSearchParams(window.location.search).get(name)
    : null

const labSwitch = (name: string) => labParam(name) === 'off'

const LabLeanBlockNode =
  process.env.NEXT_PUBLIC_BOARD_LAB !== 'enabled'
    ? undefined
    : labParam('node') === 'lean'
    ? // eslint-disable-next-line @typescript-eslint/no-var-requires
      (require('lab/LeanBlockNode') as typeof import('lab/LeanBlockNode'))
        .LeanBlockNode
    : labParam('node') === 'lean-chakra'
    ? (
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        require('lab/LeanChakraBlockNode') as typeof import('lab/LeanChakraBlockNode')
      ).LeanChakraBlockNode
    : undefined

const isCullingDisabledByLab = labSwitch('cull')

// Lab only: a fixed number of blocks mounted per frame.
const labFixedBatch = Number(labParam('batch')) || undefined

type Props = {
  answersCounts?: AnswersCount[]
  onUnlockProPlanClick?: () => void
  graphContainerRef: React.MutableRefObject<HTMLDivElement | null>
}

const MyComponent = memo(
  ({ answersCounts, onUnlockProPlanClick, graphContainerRef }: Props) => {
    const { typebot, hideEdges } = useTypebot()
    const draggingBlockId = useGraphInteraction(
      (state) => state.draggingBlockId
    )
    const { graphPosition } = useGraphPosition()

    const visibleItems = useMemo(() => {
      if (!typebot?.blocks || !graphContainerRef.current) return []

      const containerWidth = graphContainerRef.current.offsetWidth
      const containerHeight = graphContainerRef.current.offsetHeight

      const baseVisible = typebot.blocks.filter((block) => {
        if (!block.graphCoordinates) return false

        if (isCullingDisabledByLab) return true

        return isItemVisible(
          block,
          graphPosition,
          containerWidth,
          containerHeight,
          typebot.blocks.length
        )
      })

      if (!draggingBlockId) return baseVisible

      const draggingBlock = typebot.blocks.find(
        (block) => block.id === draggingBlockId
      )
      if (!draggingBlock) return baseVisible

      const alreadyVisible = baseVisible.some(
        (block) => block.id === draggingBlockId
      )
      if (alreadyVisible) return baseVisible

      return [...baseVisible, draggingBlock]
    }, [
      typebot?.blocks,
      graphPosition,
      graphContainerRef,
      draggingBlockId,
    ])

    const distanceToCentre = useMemo(() => {
      const container = graphContainerRef.current
      const centreX = (container?.offsetWidth ?? 0) / 2
      const centreY = (container?.offsetHeight ?? 0) / 2

      return (block: Block) =>
        Math.hypot(
          block.graphCoordinates.x * graphPosition.scale +
            graphPosition.x -
            centreX,
          block.graphCoordinates.y * graphPosition.scale +
            graphPosition.y -
            centreY
        )
    }, [graphPosition, graphContainerRef])

    // Blocks enter and leave the board a few per frame, never a screenful in
    // one go (see useBlocksOnBoard).
    const renderedIds = useBlocksOnBoard(visibleItems, {
      distanceToCentre,
      fixedBatch: labFixedBatch,
    })

    // Changes to the content of the blocks also reach the board at low
    // priority, as they always did.
    const deferredBlocks = useDeferredValue(typebot?.blocks)

    const renderedItems = useMemo(
      () =>
        (deferredBlocks ?? []).filter(
          (block) => block.graphCoordinates && renderedIds.has(block.id)
        ),
      [deferredBlocks, renderedIds]
    )

    const visibleItemsMap = useMemo(() => {
      const map = new Map<string, Block>()
      renderedItems.forEach((item) => {
        map.set(item.id, item)
      })
      return map
    }, [renderedItems])

    const visibleEdges = useMemo(() => {
      if (!typebot?.edges) return []

      return typebot.edges.filter((edge) => {
        const fromVisible = visibleItemsMap.has(edge.from.blockId)
        const toVisible = visibleItemsMap.has(edge.to.blockId)

        return fromVisible || toVisible
      })
    }, [typebot?.edges, visibleItemsMap])

    const blockIndexById = useMemo(() => {
      const map = new Map<string, number>()
      typebot?.blocks.forEach((b, i) => map.set(b.id, i))
      return map
    }, [typebot?.blocks])

    return (
      <>
          {!hideEdges && <Edges
            edges={visibleEdges}
            answersCounts={answersCounts}
            onUnlockProPlanClick={onUnlockProPlanClick}
          />}

        {renderedItems.map((block) => {
          const blockIndex = blockIndexById.get(block.id)
          if (blockIndex === undefined) return null
          if (LabLeanBlockNode)
            return (
              <LabLeanBlockNode
                block={block}
                blockIndex={blockIndex}
                key={block.id}
              />
            )

          return (
            <BlockNode
              block={block}
              blockIndex={blockIndex}
              key={block.id}
            />
          )
        })}
      </>
    )
  }
)

// Performance hack, never rerender when graph (parent) is panned
const areEqual = () => true

export default React.memo(MyComponent, areEqual)
