import { type Counter, type Histogram, metrics } from '@opentelemetry/api'

const meter = () => metrics.getMeter('afterm-server')

let toolCalls: Counter | undefined
let historyFailures: Counter | undefined
let searchRequests: Counter | undefined
let searchDuration: Histogram | undefined

export const mcpToolCalls: Counter = {
  add: (value, attributes, context) => {
    toolCalls ??= meter().createCounter('afterm.mcp.tool.calls')
    toolCalls.add(value, attributes, context)
  },
}

export const historyWriteFailures: Counter = {
  add: (value, attributes, context) => {
    historyFailures ??= meter().createCounter('afterm.history.write.failures')
    historyFailures.add(value, attributes, context)
  },
}

export const groupSearchRequests: Counter = {
  add: (value, attributes, context) => {
    searchRequests ??= meter().createCounter('afterm.group_search.requests')
    searchRequests.add(value, attributes, context)
  },
}

export const groupSearchDuration: Histogram = {
  record: (value, attributes, context) => {
    searchDuration ??= meter().createHistogram('afterm.group_search.duration', { unit: 'ms' })
    searchDuration.record(value, attributes, context)
  },
}
