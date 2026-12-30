import { useBlockCoordinates, useCoordinatesReady, useGraph } from 'contexts/GraphContext'
import { Block, Step } from 'models'
import React, { memo, useEffect, useRef } from 'react'
import { sanitizeBubbleHtml } from 'services/sanitizeHtml'

/**
 * PROTOTYPE, lab only (`?node=lean`): the same information a block shows
 * today, drawn with plain elements and one static stylesheet, and without
 * any interaction. It exists to answer one question before the real work
 * starts: how cheap can a block be to mount and paint? It is not a
 * replacement for BlockNode.
 */

const css = `
.lean-block{position:absolute;box-sizing:border-box;width:313px;padding:16px;border-radius:12px;background:#fff;border:2px solid #fff;box-shadow:0 4px 6px -1px rgba(0,0,0,.1),0 2px 4px -1px rgba(0,0,0,.06);font-family:inherit;color:#1a202c;user-select:none;cursor:pointer;z-index:1}
.lean-block.lean-warning{border-color:#d69e2e}
.lean-title{font-weight:600;padding:0 4px;margin-bottom:8px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.lean-step{position:relative;box-sizing:border-box;margin-top:6px;padding:10px 12px;border:2px solid #e2e8f0;border-radius:8px;background:#f7fafc;font-size:14px}
.lean-head{display:flex;align-items:center;gap:8px;font-weight:500}
.lean-icon{width:16px;height:16px;flex:none}
.lean-divider{height:1px;background:#e2e8f0;margin:8px 0}
.lean-body{color:#4a5568;overflow-wrap:anywhere}
.lean-body p{margin:0}
.lean-item{position:relative;margin-top:6px;padding:8px 10px;border:1px solid #e2e8f0;border-radius:6px;background:#fff}
.lean-target{position:absolute;left:-32px;top:19px;width:15px;height:15px;visibility:hidden}
.lean-source{position:absolute;right:-34px;bottom:10px;width:32px;height:32px;display:flex;align-items:center;justify-content:center;cursor:copy}
.lean-item .lean-source{right:-48px;bottom:2px}
.lean-source::after{content:'';box-sizing:border-box;width:13px;height:13px;border-radius:50%;border:3.5px solid #90cdf4;background:#edf2f7}
`

let isStyleInjected = false

const injectStyle = () => {
  if (isStyleInjected || typeof document === 'undefined') return
  isStyleInjected = true
  const style = document.createElement('style')
  style.textContent = css
  document.head.appendChild(style)
}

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

export const LeanBlockNode = memo(({ block }: Props) => {
  injectStyle()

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

  // Same registry the real endpoints use, so the real edges attach to these.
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

  return (
    <div
      id={`block-node-${block.id}`}
      data-testid="block"
      className={block.hasConnection ? 'lean-block' : 'lean-block lean-warning'}
      style={{
        transform: `translate(${coordinates?.x ?? 0}px, ${
          coordinates?.y ?? 0
        }px)`,
      }}
    >
      <div className="lean-title">{block.title}</div>
      {block.steps.map((step: Step, index) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const items: any[] | undefined = (step as any).items
        const html = htmlOf(step)
        const hasDefaultConnector =
          index === lastIndex &&
          !stepsWithoutDefaultConnector.includes(step.type)

        return (
          <div className="lean-step" data-testid="step" key={step.id}>
            <div className="lean-head">
              <svg className="lean-icon" viewBox="0 0 24 24" fill="none">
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
              <span>{labels[step.type] ?? step.type}</span>
            </div>
            {step.type !== 'start' && (
              <>
                <div className="lean-divider" />
                {html !== undefined && (
                  <div
                    className="lean-body"
                    dangerouslySetInnerHTML={{
                      __html: sanitizeBubbleHtml(html),
                    }}
                  />
                )}
                {items?.map((item) => (
                  <div className="lean-item" data-testid="item" key={item.id}>
                    {typeof item.content === 'string'
                      ? item.content
                      : 'Configurar...'}
                    <div
                      className="lean-source"
                      data-testid="endpoint"
                      ref={refOf(sources.current, item.id)}
                    />
                  </div>
                ))}
              </>
            )}
            <div
              className="lean-target"
              ref={refOf(targets.current, step.id)}
            />
            {hasDefaultConnector && (
              <div
                className="lean-source"
                data-testid="endpoint"
                ref={refOf(sources.current, step.id)}
              />
            )}
          </div>
        )
      })}
    </div>
  )
})

LeanBlockNode.displayName = 'LeanBlockNode'
