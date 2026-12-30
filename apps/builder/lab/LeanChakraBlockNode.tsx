import { Box, Flex, Text } from '@chakra-ui/react'
import {
  useBlockCoordinates,
  useCoordinatesReady,
  useGraph,
} from 'contexts/GraphContext'
import { Block, Step } from 'models'
import React, { memo, useEffect, useRef } from 'react'
import { sanitizeBubbleHtml } from 'services/sanitizeHtml'

/**
 * PROTOTYPE, lab only (`?node=lean-chakra`): LeanBlockNode again, element for
 * element, but written with Chakra components and style props the way the
 * rest of the board is. Comparing the two isolates what Chakra itself costs
 * from what the leaner structure saves.
 */

const labels: Record<string, string> = {
  start: 'Início',
  text: 'Mensagem',
  'text input': 'Pergunta aberta',
  name: 'Nome',
  email: 'E-mail',
  'choice input': 'Múltipla escolha',
  Condition: 'Condição',
  'assign to team': 'Direcionar conversa',
  'end conversation': 'Encerrar conversa',
}

const stepsWithoutDefaultConnector = [
  'choice input',
  'Condition',
  'assign to team',
  'end conversation',
]

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const htmlOf = (step: any): string | undefined =>
  step.content?.html ?? step.options?.message?.html

type EndpointRef = React.MutableRefObject<HTMLDivElement | null>

type Props = { block: Block; blockIndex: number }

export const LeanChakraBlockNode = memo(({ block }: Props) => {
  const {
    addSourceEndpoint,
    removeSourceEndpoint,
    addTargetEndpoint,
    removeTargetEndpoint,
  } = useGraph()
  const coordinates = useBlockCoordinates(block.id)
  const coordinatesReady = useCoordinatesReady()

  const sources = useRef(new Map<string, EndpointRef>())
  const targets = useRef(new Map<string, EndpointRef>())

  const refOf =
    (registry: Map<string, EndpointRef>, id: string) =>
    (element: HTMLDivElement | null) => {
      const ref = registry.get(id) ?? { current: null }
      ref.current = element
      registry.set(id, ref)
    }

  useEffect(() => {
    if (!coordinatesReady) return
    const sourceIds = [...sources.current.keys()]
    const targetIds = [...targets.current.keys()]
    sources.current.forEach((ref, id) => addSourceEndpoint({ id, ref }))
    targets.current.forEach((ref, id) => addTargetEndpoint({ id, ref }))

    return () => {
      sourceIds.forEach((id) => removeSourceEndpoint(id))
      targetIds.forEach((id) => removeTargetEndpoint(id))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coordinatesReady, block.steps])

  const lastIndex = block.steps.length - 1

  const sourceEndpoint = (id: string, isItem: boolean) => (
    <Flex
      ref={refOf(sources.current, id)}
      data-testid="endpoint"
      pos="absolute"
      right={isItem ? '-48px' : '-34px'}
      bottom={isItem ? '2px' : '10px'}
      boxSize="32px"
      align="center"
      justify="center"
      cursor="copy"
      _after={{
        content: '""',
        boxSizing: 'border-box',
        boxSize: '13px',
        rounded: 'full',
        borderWidth: '3.5px',
        borderColor: 'blue.200',
        bgColor: 'gray.100',
      }}
    />
  )

  return (
    <Box
      id={`block-node-${block.id}`}
      data-testid="block"
      pos="absolute"
      w="313px"
      p="4"
      rounded="xl"
      bgColor="#ffffff"
      borderWidth="2px"
      borderColor={block.hasConnection ? '#ffffff' : 'yellow.500'}
      shadow="md"
      userSelect="none"
      cursor="pointer"
      zIndex={1}
      style={{
        transform: `translate(${coordinates?.x ?? 0}px, ${
          coordinates?.y ?? 0
        }px)`,
      }}
    >
      <Text fontWeight="semibold" px="1" mb="2" noOfLines={1}>
        {block.title}
      </Text>
      {block.steps.map((step: Step, index) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const items: any[] | undefined = (step as any).items
        const html = htmlOf(step)
        const hasDefaultConnector =
          index === lastIndex &&
          !stepsWithoutDefaultConnector.includes(step.type)

        return (
          <Box
            key={step.id}
            data-testid="step"
            pos="relative"
            mt="6px"
            py="10px"
            px="3"
            borderWidth="2px"
            borderColor="gray.200"
            rounded="lg"
            bgColor="gray.50"
            fontSize="14px"
          >
            <Flex align="center" gap="2" fontWeight="medium">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                <rect
                  x="3"
                  y="3"
                  width="18"
                  height="18"
                  rx="4"
                  stroke="#4a5568"
                  strokeWidth="2"
                />
                <path d="M8 12h8M12 8v8" stroke="#4a5568" strokeWidth="2" />
              </svg>
              <Text as="span">{labels[step.type] ?? step.type}</Text>
            </Flex>
            {step.type !== 'start' && (
              <>
                <Box h="1px" bgColor="gray.200" my="2" />
                {html !== undefined && (
                  <Box
                    color="gray.600"
                    overflowWrap="anywhere"
                    dangerouslySetInnerHTML={{
                      __html: sanitizeBubbleHtml(html),
                    }}
                  />
                )}
                {items?.map((item) => (
                  <Box
                    key={item.id}
                    data-testid="item"
                    pos="relative"
                    mt="6px"
                    py="2"
                    px="10px"
                    borderWidth="1px"
                    borderColor="gray.200"
                    rounded="md"
                    bgColor="#ffffff"
                  >
                    {typeof item.content === 'string'
                      ? item.content
                      : 'Configurar...'}
                    {sourceEndpoint(item.id, true)}
                  </Box>
                ))}
              </>
            )}
            <Box
              ref={refOf(targets.current, step.id)}
              pos="absolute"
              left="-32px"
              top="19px"
              boxSize="15px"
              visibility="hidden"
            />
            {hasDefaultConnector && sourceEndpoint(step.id, false)}
          </Box>
        )
      })}
    </Box>
  )
})

LeanChakraBlockNode.displayName = 'LeanChakraBlockNode'
