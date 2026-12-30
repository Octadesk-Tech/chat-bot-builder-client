import {
  Block,
  BubbleStepType,
  DraggableStepType,
  Edge,
  InputStepType,
  LogicStepType,
  OctaBubbleStepType,
  OctaStepType,
  Step,
  Typebot,
  defaultSettings,
  defaultTheme,
} from 'models'
import { parseNewStep } from 'services/typebots/typebots'
import { fixedPersonProperties } from 'helpers/presets/variables-presets'

export const LAB_TYPEBOT_PREFIX = 'lab'
export const DEFAULT_LAB_BLOCKS = 100

const COLUMN_GAP = 460
const ROW_GAP = 780
const FIXED_DATE = '2026-01-01T00:00:00.000Z'

const SENTENCES = [
  'Olá! Que bom ter você por aqui.',
  'Para continuar, preciso confirmar alguns dados do seu cadastro.',
  'Nosso horário de atendimento é de segunda a sexta, das 9h às 18h.',
  'Você pode acompanhar o andamento do seu pedido pelo link enviado por e-mail.',
  'Se preferir, posso transferir a conversa para um dos nossos especialistas.',
  'Antes de encerrar, existe mais alguma coisa em que eu possa ajudar?',
  'Recebemos a sua solicitação e ela já está em análise pelo nosso time.',
  'Escolha uma das opções abaixo para que eu possa direcionar o atendimento.',
]

const BODY_STEP_TYPES: DraggableStepType[] = [
  BubbleStepType.TEXT,
  BubbleStepType.TEXT,
  BubbleStepType.TEXT,
  InputStepType.TEXT,
  InputStepType.ASK_NAME,
  InputStepType.EMAIL,
]

type Terminator = 'none' | 'choice' | 'condition' | 'assign' | 'end'

/** Deterministic PRNG so every run of the lab renders the exact same board. */
const mulberry32 = (seed: number) => {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const richContent = (text: string) => ({
  html: `<div>${text}</div>`,
  richText: [{ type: 'p', children: [{ text }] }],
  plainText: text,
})

/**
 * A step that asks for the name or the e-mail is created with only the token
 * of the contact field it fills. The first time the editor draws such a step
 * it resolves the token to a variable and writes the result to the typebot
 * (InputContent), so every bot that was saved once already has it resolved.
 *
 * The lab bot must look like a saved bot: without this, drawing each of these
 * steps for the first time rewrote the whole typebot, and that write, which
 * real bots do not pay, dominated the cost of bringing blocks on screen.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const resolveInitialVariable = (step: any) => {
  const token = step.options?.initialVariableToken
  if (!token || step.options.variableId) return
  const variable = fixedPersonProperties.find((p) => p.token === token)
  if (!variable) return
  step.options = {
    ...step.options,
    variableId: variable.id,
    property: {
      domain: variable.domain,
      name: variable.name,
      type: variable.type ?? 'string',
      token: variable.token,
    },
  }
}

export const parseLabBlocksCount = (typebotId: string): number | undefined => {
  const match = new RegExp(`^${LAB_TYPEBOT_PREFIX}(?:-(\\d+))?$`).exec(
    typebotId
  )
  if (!match) return undefined
  const count = match[1] ? parseInt(match[1], 10) : DEFAULT_LAB_BLOCKS
  return Math.max(2, Math.min(count, 5000))
}

export const buildSyntheticTypebot = (
  typebotId: string,
  blocksCount: number
): Typebot => {
  const random = mulberry32(blocksCount * 7919 + 17)
  const pick = <T,>(values: T[]): T =>
    values[Math.floor(random() * values.length)]
  const text = () => {
    const sentences = 1 + Math.floor(random() * 3)
    return Array.from({ length: sentences }, () => pick(SENTENCES)).join(' ')
  }

  const columns = Math.ceil(Math.sqrt(blocksCount) * 1.25)
  const blockId = (index: number) => `lab-block-${index}`
  const edges: Edge[] = []

  const connect = (
    from: Edge['from'],
    targetIndex: number
  ): string | undefined => {
    if (targetIndex >= blocksCount) return undefined
    const id = `lab-edge-${edges.length}`
    edges.push({ id, from, to: { blockId: blockId(targetIndex) } })
    return id
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const newStep = (type: DraggableStepType, block: string, id: string): any => {
    // parseNewStep guarantees the same shape the editor creates on drop;
    // only the random ids are replaced so the board is reproducible.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const step = parseNewStep(type, block) as any
    step.id = id
    resolveInitialVariable(step)
    if (Array.isArray(step.items))
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      step.items = step.items.map((item: any, itemIndex: number) => ({
        ...item,
        id: `${id}-item-${itemIndex}`,
        stepId: id,
      }))
    return step
  }

  const pickTerminator = (): Terminator => {
    const roll = random()
    if (roll < 0.45) return 'none'
    if (roll < 0.65) return 'choice'
    if (roll < 0.8) return 'condition'
    if (roll < 0.9) return 'assign'
    return 'end'
  }

  const blocks: Block[] = []

  const startStepId = 'lab-step-0-0'
  blocks.push({
    id: blockId(0),
    title: 'Início',
    graphCoordinates: { x: 0, y: 0 },
    hasConnection: true,
    steps: [
      {
        id: startStepId,
        blockId: blockId(0),
        type: 'start',
        label: 'Início',
        outgoingEdgeId: connect({ blockId: blockId(0), stepId: startStepId }, 1),
      } as Step,
    ],
  })

  for (let index = 1; index < blocksCount; index++) {
    const id = blockId(index)
    const steps: Step[] = []
    const stepId = () => `lab-step-${index}-${steps.length}`

    const bodySteps = 1 + Math.floor(random() * 3)
    for (let i = 0; i < bodySteps; i++) {
      const type = pick(BODY_STEP_TYPES)
      const step = newStep(type, id, stepId())
      if (type === BubbleStepType.TEXT) step.content = richContent(text())
      else step.options = { ...step.options, message: richContent(text()) }
      steps.push(step)
    }

    const terminator = pickTerminator()

    if (terminator === 'none') {
      const last = steps[steps.length - 1]
      last.outgoingEdgeId = connect({ blockId: id, stepId: last.id }, index + 1)
    }

    if (terminator === 'choice') {
      const step = newStep(InputStepType.CHOICE, id, stepId())
      step.options = { ...step.options, message: richContent(text()) }
      const options = 2 + Math.floor(random() * 2)
      const template = step.items[0]
      step.items = Array.from({ length: options }, (_, itemIndex) => {
        const itemId = `${step.id}-item-${itemIndex}`
        return {
          ...template,
          id: itemId,
          stepId: step.id,
          content: `Opção ${itemIndex + 1}`,
          outgoingEdgeId: connect(
            { blockId: id, stepId: step.id, itemId },
            index + 1 + itemIndex
          ),
        }
      })
      steps.push(step)
    }

    if (terminator === 'condition') {
      const step = newStep(LogicStepType.CONDITION, id, stepId())
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      step.items = step.items.map((item: any) => ({
        ...item,
        outgoingEdgeId: connect(
          { blockId: id, stepId: step.id, itemId: item.id },
          index + 1
        ),
      }))
      step.outgoingEdgeId = connect({ blockId: id, stepId: step.id }, index + 2)
      steps.push(step)
    }

    if (terminator === 'assign')
      steps.push(newStep(OctaStepType.ASSIGN_TO_TEAM, id, stepId()))

    if (terminator === 'end') {
      const step = newStep(OctaBubbleStepType.END_CONVERSATION, id, stepId())
      step.content = richContent('Obrigado pelo contato. Até a próxima!')
      steps.push(step)
    }

    blocks.push({
      id,
      title: `Bloco ${index}`,
      graphCoordinates: {
        x: (index % columns) * COLUMN_GAP,
        y: Math.floor(index / columns) * ROW_GAP,
      },
      hasConnection: true,
      steps,
    })
  }

  return {
    id: typebotId,
    name: `Board lab (${blocksCount} blocos)`,
    workspaceId: 'lab-workspace',
    folderId: null,
    publicId: null,
    publishedTypebotId: null,
    customDomain: null,
    icon: null,
    availableFor: ['web'],
    blocks,
    edges,
    variables: [],
    theme: defaultTheme,
    settings: defaultSettings,
    createdAt: FIXED_DATE,
    updatedAt: FIXED_DATE,
  } as unknown as Typebot
}
