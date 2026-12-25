interface VsCodeApi {
  postMessage(message: unknown): void
  getState<T>(): T | undefined
  setState<T>(state: T): T
}

declare function acquireVsCodeApi(): VsCodeApi

let browserState: unknown
export const isVsCodeWebview = typeof acquireVsCodeApi === 'function'

export const vscodeApi: VsCodeApi =
  isVsCodeWebview
    ? acquireVsCodeApi()
    : {
        postMessage: () => undefined,
        getState: <T>() => browserState as T | undefined,
        setState: <T>(state: T) => {
          browserState = state
          return state
        },
      }

export function createRequestId(): string {
  return typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `request-${Date.now()}-${Math.random().toString(16).slice(2)}`
}
