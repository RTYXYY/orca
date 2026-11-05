import { registerLazyIpcHandleGroup } from './lazy-ipc-handle-group'

const BITBUCKET_SERVER_IPC_CHANNELS = [
  'bitbucketServer:connect',
  'bitbucketServer:disconnect',
  'bitbucketServer:status'
] as const

export function registerLazyBitbucketServerHandlers(): void {
  registerLazyIpcHandleGroup(BITBUCKET_SERVER_IPC_CHANNELS, async () => {
    const { registerBitbucketServerHandlers } = await import('./bitbucket-server')
    registerBitbucketServerHandlers()
  })
}
