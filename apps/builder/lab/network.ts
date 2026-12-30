import axios, { AxiosAdapter, AxiosRequestConfig } from 'axios'
import { url as urlResolver } from '@octadesk-tech/services'
import { buildSyntheticTypebot, parseLabBlocksCount } from './syntheticTypebot'

const LAB_ORIGIN = 'https://board-lab.invalid'

declare global {
  interface Window {
    /**
     * Recorded typebots to open instead of a synthetic one, by the id used in
     * the URL: the answer of the real "get typebot" request, as it came. Set
     * before the app loads (a test does it with an init script). Lets the lab
     * measure a real bot without its backend; every other lookup still gets
     * the empty answers below.
     */
    __boardLabFixtures?: Record<string, unknown>
  }
}

/** Every API name the builder resolves through @octadesk-tech/services. */
const API_NAMES = [
  'chatBotsUrl',
  'chatUrl',
  'chatAgentsUrl',
  'chatIntegratorUrl',
  'mainBff',
  'secrets',
  'calendar',
  'personsService',
  'persons',
  'company',
  'customFields',
  'commerce',
  'ai',
]

export type LabRequest = {
  method: string
  api: string
  path: string
  /** false when no explicit route matched and the generic fallback answered. */
  matched: boolean
  body?: unknown
}

type Route = {
  api: string
  method?: string
  path: RegExp
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  reply: (match: RegExpExecArray, config: AxiosRequestConfig) => any
}

const routes: Route[] = [
  { api: 'chatBotsUrl', method: 'get', path: /^builder\/all/, reply: () => [] },
  {
    api: 'chatBotsUrl',
    method: 'get',
    path: /^builder\/([^/?]+)/,
    reply: ([, typebotId]) => {
      const fixture = window.__boardLabFixtures?.[typebotId]
      if (fixture) return fixture
      const blocksCount = parseLabBlocksCount(typebotId)
      if (!blocksCount) return null
      return {
        ...buildSyntheticTypebot(typebotId, blocksCount),
        webhooks: [],
      }
    },
  },
  { api: 'chatBotsUrl', path: /^builder\//, reply: () => ({ saved: true }) },
  // Save: the editor PUTs the whole typebot as `{ bot }`.
  { api: 'mainBff', path: /.*/, reply: () => ({}) },
  { api: 'chatUrl', path: /^integrator/, reply: () => [] },
  { api: 'chatUrl', path: /^flux\/slim\/bot/, reply: () => ({ fluxes: [] }) },
  { api: 'chatUrl', path: /^groups/, reply: () => [] },
  { api: 'chatUrl', path: /^public-tags/, reply: () => [] },
  { api: 'chatAgentsUrl', method: 'get', path: /.*/, reply: () => [] },
  {
    api: 'company',
    path: /^model/,
    reply: () => ({ company: { features: {} } }),
  },
  { api: 'customFields', method: 'get', path: /.*/, reply: () => [] },
  { api: 'persons', method: 'get', path: /.*/, reply: () => [] },
  { api: 'personsService', method: 'get', path: /.*/, reply: () => [] },
  { api: 'ai', method: 'get', path: /.*/, reply: () => [] },
  {
    api: '',
    path: /api\/tenant\/service-references/,
    reply: () => ({ apis: {} }),
  },
]

const parseTarget = (config: AxiosRequestConfig) => {
  const baseURL = config.baseURL ?? ''
  const fullUrl = `${baseURL.replace(/\/+$/, '')}/${(config.url ?? '').replace(
    /^\/+/,
    ''
  )}`
  if (!fullUrl.startsWith(LAB_ORIGIN))
    return { api: '', path: fullUrl.replace(/^\/+/, '') }
  const [api, ...rest] = fullUrl.slice(LAB_ORIGIN.length + 1).split('/')
  return { api, path: rest.join('/') }
}

const parseBody = (data: unknown) => {
  if (typeof data !== 'string') return data
  try {
    return JSON.parse(data)
  } catch {
    return data
  }
}

export const installLabNetwork = (requests: LabRequest[]) => {
  const adapter: AxiosAdapter = async (config) => {
    const method = (config.method ?? 'get').toLowerCase()
    const { api, path } = parseTarget(config)
    const route = routes.find(
      (candidate) =>
        candidate.api === api &&
        (!candidate.method || candidate.method === method) &&
        candidate.path.test(path)
    )
    requests.push({
      method,
      api,
      path,
      matched: !!route,
      body: method === 'get' ? undefined : parseBody(config.data),
    })

    const data = route
      ? route.reply(route.path.exec(path) as RegExpExecArray, config)
      : method === 'get'
      ? []
      : {}

    // Answer on a later task, like a real request would.
    await new Promise((resolve) => setTimeout(resolve, 0))

    return {
      data,
      status: 200,
      statusText: 'OK',
      headers: {},
      config,
      request: {},
    }
  }

  // Instances created by `axios.create()` copy the defaults at creation time,
  // so this must run before any service client is built.
  axios.defaults.adapter = adapter

  urlResolver.setAPIURLs(
    Object.fromEntries(API_NAMES.map((name) => [name, `${LAB_ORIGIN}/${name}`]))
  )
}
