# Performance do board

Registro do trabalho de performance do board (o `Graph` do editor) e instruções do
laboratório usado para medi-lo. Atualizado em 30/12/2026.

Relatório com gráficos (acesso restrito): https://claude.ai/artifact/M1xbUZH1G6iwSTsMYcNgGo

## Estado atual

- O skeleton do zoom-out foi removido: os blocos mantêm o detalhe completo de 100% a 20%.
- Critério de aceite atingido: nenhum frame acima de 100 ms no roteiro de pan e zoom, com
  300 blocos e CPU 4× mais lenta.
- A arquitetura foi mantida (DOM, React e Chakra). Mudou a forma como o estado chega aos
  componentes e como os blocos entram na tela.

## Como o board evita engasgos

| Mecanismo | Onde | O que garante |
| --- | --- | --- |
| Stores com seletores | `contexts/GraphContext.tsx` (`GraphInteractionStore`, `EndpointsStore`, `CoordinatesStore`), `contexts/GraphDndContext.tsx` | Clicar, arrastar, conectar ou passar o ponteiro re-renderiza só os componentes envolvidos |
| Viewport imperativo | `ViewportStore` em `contexts/GraphContext.tsx`, `components/shared/Graph/Graph.tsx` | Pan e zoom aplicam a transformação direto no DOM; o resto do board só enxerga a posição "assentada", 200 ms depois do último movimento |
| Edges puras | `EndpointsStore.measureBlock`, `components/shared/Graph/Edges/Edge.tsx` | Cada conector é medido dentro do próprio bloco, só quando o bloco muda; edges não medem o DOM no render |
| Montagem em lotes | `components/shared/Graph/useBlocksOnBoard.ts` | Os blocos que entram na tela são montados poucos por frame, do centro para as bordas; o tamanho do lote se ajusta pelos frames perdidos |

Regras para não regredir:

- Estado que muda durante uma interação (hover, foco, arrasto, conexão em desenho) não vai
  em Context: use os hooks com seletor (`useGraphInteraction`, `useMouseOverThisBlock`,
  `useEndpointOffset`, `useBlockCoordinates`).
- Quem só escreve a posição do board usa `useSetGraphPosition()`, que não re-renderiza.
- Nada de `getBoundingClientRect` no render de blocos, steps ou edges.
- Não derive estado com `useState` + `useEffect` dentro de bloco ou step: isso dobra o
  render na montagem. Derive no render (`useMemo`).

## Fases

| Fase | Situação | O que mudou |
| --- | --- | --- |
| 0. Régua | Feita | Laboratório, suíte de interação (33 cenários) e roteiro de medição de frames |
| 1. Cortar cascatas | Feita | Bloco focado, bloco arrastado, conexão em desenho, edge selecionada, bloco sob o ponteiro e registro de conectores saíram do Context para stores com seletores. Trouxe a maior parte do ganho |
| 2. Viewport imperativo | Feita em parte | Mover o board não passa mais pelo React. Ficou de fora montar blocos durante o pan: eles só entram quando o pan pausa |
| 3. Edges puras | Feita | Medição dos conectores por bloco; corrigiu a edge solta ao adicionar um step acima de outro |
| 4. Enxugar o bloco | Primeiro corte | Validação, nome da variável e fim do bloco derivados no render; espaços entre steps e miolo dos conectores como elementos simples; Popover sem uso removido de cada step |
| 5. Remover o skeleton | Feita | Detalhe completo em qualquer zoom, com montagem em lotes |
| 6. Escrita (opcional) | Não iniciada | Índice derivado de conexões, fim da cópia completa do bot a cada edição (`updateStep`), migração dos arquivos que usam `useTypebot()` para seletores |

Trabalho anterior, de junho e julho de 2026 (commits `40159f9d` e `cf52ad8f`): coordenadas
dos blocos num store externo, posição do board isolada, ações do `TypebotContext` estáveis,
`useTypebotSelector` para ler partes do bot, cache do `DOMPurify` e o skeleton de zoom-out,
agora removido.

## Resultados

Mediana de 3 execuções, build de produção, CPU 4× mais lenta. Cada célula: fps · ms com a
thread principal travada · pior frame em ms.

Board sintético denso, 300 blocos (30/12/2026):

| Gesto | Original, com skeleton | Atual, sem skeleton |
| --- | --- | --- |
| Pan em 40% | 48,5 · 1.581 · 433 | 59,7 · 0 · 33 |
| Pan em 20% | 55,5 · 513 · 200 | 57,1 · 2 · 67 |
| Pan com pausas em 20% | 44,3 · 2.136 · 350 | 54,7 · 0 · 50 |
| Zoom de 100% a 20% e volta | 46,8 · 721 · 200 | 59,2 · 0 · 50 |

Interações, 300 blocos, ms com a thread travada (21/12/2026):

| Gesto | Original | Fase 1 | Fase 4 |
| --- | --- | --- | --- |
| Pan com pausas em 100% | 2.849 | 456 | 117 |
| Clicar em blocos | 800 | 97 | 74 |
| Desenhar uma conexão | 997 | 0 | 0 |
| Arrastar um bloco | 743 | 0 | 8 |

Bot real do QA, 243 blocos (29 e 30/12/2026): nenhum frame acima de 100 ms em nenhum zoom;
de 100% a 40% o tempo travado foi a zero, e em 20% empata com o skeleton. Com CPU normal,
original e atual fazem 60 fps em quase todos os gestos: o ganho aparece em máquinas lentas.

Único cenário em que o skeleton ainda ganhava: board denso, CPU normal, pan com pausas em
20% (54,7 fps contra 59,3, pior frame de 50 ms).

As tabelas completas e os relatórios brutos ficam em `playwright/lab-perf-reports/`, que não
é versionada.

## O que ficou de fora

- **Culling durante o pan.** Num pan longo e contínuo, a área nova fica vazia até a pausa
  de 200 ms.
- **Cortes profundos no bloco.** Reescrever a casca do bloco e do step e usar uma camada
  única de menu, modal e tooltip para o board inteiro. É a mudança de maior risco, porque
  mexe em toda a interação do bloco.
- **Fase 6**, que afeta a edição e não a navegação.

Chakra foi mantido. Custo de script para montar um bloco, com CPU 4× mais lenta:

| Variante | Por bloco |
| --- | --- |
| Bloco original | 130 ms |
| Bloco atual | 24,5 ms |
| Protótipo enxuto, com Chakra (`?node=lean-chakra`) | 2,4 ms |
| Protótipo enxuto, sem Chakra (`?node=lean`) | 0,1 ms |

Os protótipos não têm interação, então são um piso. Esse custo não gera mais frame longo;
ele aparece no tempo para a tela encher (cerca de 0,9 s para 36 blocos num computador
lento). Se isso incomodar, o caminho é a estrutura enxuta mantendo o Chakra, que entrega
quase todo o ganho; remover o Chakra só se ainda faltar.

## Laboratório

Abre a página real do editor com um bot sintético, sem backend e sem login. Só existe em
builds com `NEXT_PUBLIC_BOARD_LAB=enabled`; um build normal não leva esse código para o
navegador.

```bash
yarn dev:lab                    # dev, porta 8099 (funciona da raiz ou de apps/builder)
yarn build:lab && yarn start:lab  # produção, porta 8098, build em .next-lab
```

Abra `/typebots/lab-300/edit` (o número é a quantidade de blocos). Parâmetros da URL:

- `?cull=off` mantém todos os blocos montados.
- `?node=lean` e `?node=lean-chakra` desenham os blocos com os protótipos enxutos.
- `?batch=N` monta N blocos por frame, em vez do lote adaptativo.

No console do navegador, `__boardLab.start()`, use o board e `__boardLab.stop()` devolvem
o relatório de frames (e os commits lentos do React, só em dev).

### Suíte de interação

```bash
yarn test:lab                                         # sobe o next dev sozinho
BOARD_LAB_URL=http://localhost:8098 yarn test:lab     # usa um servidor já no ar
```

Os cenários (`playwright/lab/*.spec.ts`) conferem o que o usuário vê e o que seria salvo,
não a implementação. Não cobrem salvar contra a API real, a tela de analytics nem a
reordenação de itens.

### Medição de frames

```bash
yarn build:lab && yarn start:lab
BOARD_LAB_URL=http://localhost:8098 yarn test:lab:perf
BOARD_LAB_CPU=4 BOARD_LAB_URL=http://localhost:8098 yarn test:lab:perf
node playwright/lab/perf-summary.js <rótulo> <rótulo>   # tabelas comparativas
```

| Variável | Uso |
| --- | --- |
| `BOARD_LAB_LABEL` | Nome do relatório (`<rótulo>-<blocos>-cpu<N>x.json`) |
| `BOARD_LAB_CPU` | Fator de lentidão da CPU (4 é a barra de aceite) |
| `BOARD_LAB_SIZES` | Tamanhos do board sintético (padrão `100,300`) |
| `BOARD_LAB_ONLY` | Expressão regular que escolhe os cenários |
| `BOARD_LAB_RUNS` | Repetições por cenário (padrão 3; vale a mediana) |
| `BOARD_LAB_FIXTURE` | Caminho de um bot gravado (a resposta de `GET chat/bots/builder/<id>`), medido no lugar do sintético; use com `BOARD_LAB_ONLY='^(pan\|zoom)'` |
| `BOARD_LAB_QUERY` | Parâmetros extras da URL, por exemplo `batch=8` |

Para a medição valer:

- Build de produção. Em dev cada render do React custa várias vezes mais.
- Máquina na tomada e sem uso. A mesma versão já mediu 49 fps parada e 11 fps com outra
  carga rodando.
- Sem trace do Playwright (o projeto `perf` já desliga): o trace fotografa o DOM a cada
  ação e penaliza justamente as telas com mais nós.
- Compare só execuções da mesma máquina e da mesma sessão.
- O Chromium headless desenha por software: os números medem script, estilo e layout, não
  a pintura na GPU. A confirmação final é o uso num navegador real.
- No WSL com pouca memória, rode um trabalho pesado por vez (build, servidor, navegador).

Não versione bots gravados do QA: eles têm conteúdo de clientes de teste.

## Bugs anteriores a este trabalho, não tratados

- Refazer depois de desfazer a exclusão de um bloco às vezes reverte (teste em `fixme`).
- Arrastar um step para fora do bloco não funciona (`useDragDistance`, em
  `contexts/GraphDndContext.tsx`).
- Os dois botões de zoom têm o mesmo `aria-label`.
- A lista de pendências só inclui steps que já foram montados na tela.
