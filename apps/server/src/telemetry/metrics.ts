import { type Counter, metrics } from '@opentelemetry/api'

const meter = () => metrics.getMeter('afterm-server')

let toolCalls: Counter | undefined
let historyFailures: Counter | undefined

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
