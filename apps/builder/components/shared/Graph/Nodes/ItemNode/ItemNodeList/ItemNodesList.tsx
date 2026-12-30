import {
  Accordion,
  AccordionButton,
  AccordionIcon,
  AccordionItem,
  AccordionPanel,
  Flex,
  Portal,
  Stack,
  Text,
  useEventListener,
} from '@chakra-ui/react'
import { CodeEditor } from 'components/shared/CodeEditor'
import { useGraph } from 'contexts/GraphContext'
import {
  computeNearestPlaceholderIndex,
  useMouseOverThisBlock,
  useStepDnd,
} from 'contexts/GraphDndContext'
import { useTypebotActions, useTypebotSelector } from 'contexts/TypebotContext'
import {
  ButtonItem,
  InputStepType,
  IntegrationStepType,
  LogicStepType,
  OctaStepType,
  OctaWabaStepType,
  StepIndices,
  StepWithItems,
  WOZAssignStep,
  WOZStepType,
  TimeTypeValue,
} from 'models'
import React, { useEffect, useRef, useState } from 'react'
import { SourceEndpoint } from '../../../Endpoints'
import { ItemNodeOverlay } from '../ItemNodeOverlay'
import {
  Container,
  ChatReturnContainer,
  HandleSelectCalendar,
  SelectedCalendar,
} from './ItemNodeList.style'
import { ItemDraggableList } from '../ItemDraggable/ItemDraggableList'

type Props = {
  step: StepWithItems | WOZAssignStep
  indices: StepIndices
  isReadOnly?: boolean
}

export const ItemNodesList = ({
  step,
  indices: { blockIndex, stepIndex },
  isReadOnly = false,
}: Props) => {
  const { createItem } = useTypebotActions()
  const block = useTypebotSelector((t) => t?.blocks[blockIndex])
  const { draggedItem, setDraggedItem } = useStepDnd()
  const placeholderRefs = useRef<HTMLDivElement[]>([])
  const { getGraphPosition } = useGraph()
  const blockId = block?.id
  const mouseOverThisBlock = useMouseOverThisBlock(blockId)
  const isMouseOverStepBlock =
    useMouseOverThisBlock(step.blockId) !== undefined
  const isDraggingOnCurrentBlock =
    (draggedItem && mouseOverThisBlock !== undefined) ?? false
  const showPlaceholders = draggedItem && !isReadOnly

  const isLastStep = block?.steps[stepIndex + 1] === undefined

  const [position, setPosition] = useState({
    x: 0,
    y: 0,
  })
  const [relativeCoordinates] = useState({ x: 0, y: 0 })
  const [expandedPlaceholderIndex, setExpandedPlaceholderIndex] = useState<
    number | undefined
  >()

  const handleGlobalMouseMove = (event: MouseEvent) => {
    if (!draggedItem || draggedItem.stepId !== step.id) return
    const { clientX, clientY } = event
    setPosition({
      ...position,
      x: clientX - relativeCoordinates.x,
      y: clientY - relativeCoordinates.y,
    })
  }
  useEventListener(window, 'mousemove', handleGlobalMouseMove)

  useEffect(() => {
    if (!isMouseOverStepBlock) setExpandedPlaceholderIndex(undefined)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isMouseOverStepBlock])

  const handleMouseMoveOnBlock = (event: MouseEvent) => {
    if (!isDraggingOnCurrentBlock || isReadOnly) return
    const index = computeNearestPlaceholderIndex(event.pageY, placeholderRefs)
    setExpandedPlaceholderIndex(index)
  }
  useEventListener(
    () => mouseOverThisBlock?.ref.current ?? null,
    'mousemove',
    handleMouseMoveOnBlock
  )

  const handleMouseUpOnBlock = (e: MouseEvent) => {
    setExpandedPlaceholderIndex(undefined)
    if (!isDraggingOnCurrentBlock) return
    const itemIndex = computeNearestPlaceholderIndex(e.pageY, placeholderRefs)
    e.stopPropagation()
    setDraggedItem(undefined)
    createItem(draggedItem as ButtonItem, {
      blockIndex,
      stepIndex,
      itemIndex,
    })
  }
  useEventListener(
    () => mouseOverThisBlock?.ref.current ?? null,
    'mouseup',
    handleMouseUpOnBlock,
    {
      capture: true,
    }
  )

  const stopPropagating = (e: React.MouseEvent) => e.stopPropagation()

  const handlePushElementRef =
    (idx: number) => (elem: HTMLDivElement | null) => {
      elem && (placeholderRefs.current[idx] = elem)
    }

  const webhook = {
    method: block?.steps[stepIndex]?.options?.method,
    url: block?.steps[stepIndex]?.options?.url,
    path: block?.steps[stepIndex]?.options?.path,
  }

  const chatReturn = {
    time: block?.steps[stepIndex]?.options?.time,
    timeType: block?.steps[stepIndex]?.options?.timeTypeValue
      === TimeTypeValue.HOUR ? 'horas' : 'minutos',
    validationError: block?.steps[stepIndex]?.options?.validationError
  }

  const getWebhookDetails = () => {
    try {
      const headers = {}

      block?.steps[stepIndex]?.options?.headers.map(
        (header) => {
          headers[header.key] = header.value
        }
      )

      const jsonPreview = {
        headers,
        body: JSON.parse(
          block?.steps[stepIndex]?.options?.body
        ),
      }

      return JSON.stringify(jsonPreview ?? '{}', undefined, 2)
    } catch {
      return 'Is not valid JSON'
    }
  }

  const isStepWithItems = step && step.items

  return (
    <Stack
      flex={1}
      spacing={1}
      maxW="full"
      onClick={stopPropagating}
      pointerEvents={isReadOnly ? 'none' : 'all'}
      color="#5A6377"
    >
      {step.type === OctaStepType.OFFICE_HOURS && (
        <Stack paddingBottom={'10px'}>
          {!block?.steps[stepIndex]?.options?.name && (
            <HandleSelectCalendar>Selecione o expediente:</HandleSelectCalendar>
          )}
          {block?.steps[stepIndex]?.options?.name && (
            <div>
              Horário: &nbsp;&nbsp;
              <SelectedCalendar>
                {block?.steps[stepIndex].options?.name}
              </SelectedCalendar>
            </div>
          )}
        </Stack>
      )}

      {step.type === IntegrationStepType.WEBHOOK && (
        <Container>
          {!webhook?.url && (
            <Text noOfLines={0}>{'Clique para editar...'}</Text>
          )}
          {webhook?.url && (
            <Text noOfLines={0}>
              {webhook.method} <br />
              {webhook.url + webhook.path}
            </Text>
          )}
          {webhook?.url && (
            <Accordion
              allowMultiple
              onClick={stopPropagating}
              pointerEvents="all"
            >
              <AccordionItem>
                <AccordionButton justifyContent="space-between">
                  <b>Detalhes</b>
                  <AccordionIcon />
                </AccordionButton>
                <AccordionPanel>
                  <CodeEditor
                    value={getWebhookDetails() ?? '{}'}
                    defaultValue={'{}'}
                    lang="json"
                    withVariableButton={false}
                    isReadOnly
                  />
                </AccordionPanel>
              </AccordionItem>
            </Accordion>
          )}
        </Container>
      )}
      {step.type === IntegrationStepType.EXTERNAL_EVENT && (
        <Container>
          <Text whiteSpace="nowrap" overflow="hidden" textOverflow="ellipsis">
            {step?.options?.url || 'Clique para editar...'}
          </Text>
        </Container>
      )}
      {step.type === LogicStepType.CHAT_RETURN && (
        <ChatReturnContainer>
          {chatReturn?.time &&
          chatReturn?.timeType &&
          !chatReturn?.validationError ? (
            <Text
              noOfLines={0}
            >{`Tempo máximo: ${chatReturn.time} ${chatReturn.timeType}`}</Text>
          ) : (
            <Text noOfLines={0}>{'Configurar...'}</Text>
          )}
        </ChatReturnContainer>
      )}
      {isStepWithItems && (
        <ItemDraggableList
          items={step.items}
          step={step as StepWithItems}
          indices={{ blockIndex, stepIndex }}
          isReadOnly={isReadOnly}
          renderPlaceholder={
            step.type !== WOZStepType.ASSIGN
              ? (idx) => (
                  <Flex
                    ref={handlePushElementRef(idx)}
                    h={
                      showPlaceholders && expandedPlaceholderIndex === idx
                        ? '50px'
                        : '2px'
                    }
                    bgColor={'gray.300'}
                    visibility={showPlaceholders ? 'visible' : 'hidden'}
                    rounded="lg"
                    transition={showPlaceholders ? 'height 200ms' : 'none'}
                  />
                )
              : undefined
          }
        />
      )}
      {isLastStep &&
        step.type !== OctaStepType.OFFICE_HOURS &&
        step.type !== InputStepType.CHOICE &&
        step.type !== IntegrationStepType.WEBHOOK &&
        step.type !== IntegrationStepType.EXTERNAL_EVENT &&
        step.type !== OctaWabaStepType.WHATSAPP_OPTIONS_LIST &&
        step.type !== OctaWabaStepType.WHATSAPP_BUTTONS_LIST &&
        step.type !== WOZStepType.ASSIGN &&
        step.type !== WOZStepType.INTERPRET_DATA_WITH_AI &&
        step.type !== LogicStepType.CHAT_RETURN && (
          <Flex
            px="4"
            py="2"
            borderWidth="1px"
            borderColor="gray.300"
            bgColor={isReadOnly ? '' : 'gray.50'}
            rounded="md"
            pos="relative"
            align="center"
            cursor={isReadOnly ? 'pointer' : 'not-allowed'}
          >
            <Text color={isReadOnly ? 'inherit' : 'gray.500'}>
              Se a regra não for válida, ir para:
            </Text>
            <SourceEndpoint
              source={{
                blockId: step.blockId,
                stepId: step.id,
              }}
              pos="absolute"
              right="-44px"
            />
          </Flex>
        )}

      {draggedItem && draggedItem.stepId === step.id && (
        <Portal>
          <ItemNodeOverlay
            item={draggedItem}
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
