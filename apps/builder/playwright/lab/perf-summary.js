/* eslint-disable @typescript-eslint/no-var-requires */
/**
 * Consolidates the perf reports written by perf.spec.ts into one comparison:
 * one table per board size and CPU setting, one column per phase.
 *
 *   node playwright/lab/perf-summary.js                 markdown to stdout
 *   node playwright/lab/perf-summary.js --json          the same data as JSON
 *   node playwright/lab/perf-summary.js baseline phase1 only these labels
 *
 * A column is a report label (BOARD_LAB_LABEL). Labels that share a prefix
 * before the first "+" are merged into the same column, so a later run with
 * extra scenarios (e.g. "baseline+interactions") adds rows to "baseline".
 */
const fs = require('fs')
const path = require('path')

const reportDir = path.join(__dirname, '..', 'lab-perf-reports')
const args = process.argv.slice(2)
const asJson = args.includes('--json')
const wanted = args.filter((arg) => !arg.startsWith('--'))

const reports = fs
  .readdirSync(reportDir)
  .filter((file) => file.endsWith('.json'))
  .map((file) => JSON.parse(fs.readFileSync(path.join(reportDir, file), 'utf8')))

const columnOf = (label) => label.split('+')[0]

// column -> "blocks|cpu" -> { scenarios, load }
const columns = new Map()
for (const report of reports) {
  const column = columnOf(report.label)
  if (wanted.length > 0 && !wanted.includes(column)) continue
  if (!columns.has(column)) columns.set(column, new Map())
  const key = `${report.blocks}|${report.cpuSlowdown}`
  const entry = columns.get(column).get(key) ?? { scenarios: {}, load: [] }
  Object.assign(entry.scenarios, report.scenarios)
  entry.load.push(
    Math.max(report.machine.loadAverageAtStart, report.machine.loadAverageAtEnd)
  )
  entry.date = report.date
  columns.get(column).set(key, entry)
}

const columnNames = wanted.length > 0 ? wanted : [...columns.keys()]
const keys = [
  ...new Set([...columns.values()].flatMap((byKey) => [...byKey.keys()])),
].sort((a, b) => {
  const [blocksA, cpuA] = a.split('|').map(Number)
  const [blocksB, cpuB] = b.split('|').map(Number)
  return cpuA - cpuB || blocksA - blocksB
})

const metric = (measurement) =>
  measurement && {
    fps: measurement.frames.fps,
    blockedMs: Math.round(measurement.frames.longAnimationFrames.blockingMs),
    worstFrameMs: Math.round(measurement.frames.frameMs.max),
    over100: measurement.frames.slowFrames.over100,
  }

const data = keys.map((key) => {
  const [blocks, cpu] = key.split('|').map(Number)
  const scenarioNames = [
    ...new Set(
      columnNames.flatMap((column) =>
        Object.keys(columns.get(column)?.get(key)?.scenarios ?? {})
      )
    ),
  ]
  return {
    blocks,
    cpu,
    load: Object.fromEntries(
      columnNames.map((column) => [
        column,
        columns.get(column)?.get(key)?.load ?? [],
      ])
    ),
    scenarios: scenarioNames.map((name) => ({
      name,
      ...Object.fromEntries(
        columnNames.map((column) => [
          column,
          metric(columns.get(column)?.get(key)?.scenarios[name]),
        ])
      ),
    })),
  }
})

if (asJson) {
  console.log(JSON.stringify({ columns: columnNames, tables: data }, null, 2))
  process.exit(0)
}

const cell = (m) =>
  m ? `${m.fps} fps · ${m.blockedMs} ms · ${m.worstFrameMs} ms` : '—'

console.log(
  'Each cell: fps · time the main thread was blocked · worst frame. ' +
    'Median of 3 runs.\n'
)
for (const table of data) {
  console.log(
    `### ${table.blocks} blocks, CPU ${
      table.cpu === 1 ? 'as is' : `${table.cpu}x slower`
    }\n`
  )
  console.log(`| Scenario | ${columnNames.join(' | ')} |`)
  console.log(`|---|${columnNames.map(() => '---').join('|')}|`)
  for (const scenario of table.scenarios)
    console.log(
      `| ${scenario.name} | ${columnNames
        .map((column) => cell(scenario[column]))
        .join(' | ')} |`
    )
  console.log(
    `\nMachine load (highest seen): ${columnNames
      .map(
        (column) =>
          `${column} ${
            table.load[column].length
              ? Math.max(...table.load[column]).toFixed(1)
              : '—'
          }`
      )
      .join(', ')}\n`
  )
}
