import { parseExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { evaluateRuntimeCompat } from '../../../../../shared/remote-runtime/protocol/protocol-compat'
import { describeRuntimeCompatBlock } from '@/runtime/hosts/display/runtime-host-copy'
import type { Translate } from '@/i18n/use-translate'
import {
  MIN_COMPATIBLE_RUNTIME_SERVER_VERSION,
  RUNTIME_PROTOCOL_VERSION
} from '../../../../../shared/remote-runtime/protocol/protocol-version'
import type { Automation } from '../../../../../shared/automations/automation-definition'
import type { Repo } from '../../../../../shared/repository/repo-types'
import type { RuntimeEnvironmentStatus } from '../../../../../shared/remote-runtime/host-status/runtime-host-status'
import type { TaskSourceContext } from '../../../../../shared/work-items/task-source-context'
import type { TaskSourceHostAvailability } from '../../task-page/source-selection/task-source-context-summary'
import type { AutomationTargetAvailability } from './automation-target-availability-types'

export function getRuntimeAutomationAvailability(
  environmentId: string,
  runtimeStatusByEnvironmentId: ReadonlyMap<string, RuntimeEnvironmentStatus> | undefined,
  t?: Translate
): AutomationTargetAvailability {
  const entry = runtimeStatusByEnvironmentId?.get(environmentId)
  if (!entry) {
    return unavailable(
      'runtime-checking',
      'Checking the selected remote server before running manually.'
    )
  }
  if (!entry.status) {
    return unavailable(
      'runtime-unavailable',
      'Reconnect this remote server before running manually.'
    )
  }
  if (entry.status.graphStatus !== 'ready') {
    return unavailable(
      'runtime-unavailable',
      'The selected remote server is not ready to run automations yet.'
    )
  }
  const compat = evaluateRuntimeCompat({
    clientProtocolVersion: RUNTIME_PROTOCOL_VERSION,
    minCompatibleServerProtocolVersion: MIN_COMPATIBLE_RUNTIME_SERVER_VERSION,
    serverProtocolVersion: entry.status.runtimeProtocolVersion ?? entry.status.protocolVersion,
    serverMinCompatibleClientProtocolVersion:
      entry.status.minCompatibleRuntimeClientVersion ?? entry.status.minCompatibleMobileVersion
  })
  if (compat.kind === 'blocked') {
    return unavailable('runtime-update-required', describeRuntimeCompatBlock(compat, t))
  }
  return { canRunNow: true, reason: 'available', message: null }
}

export function getAutomationSourceAvailability(
  sourceContext: TaskSourceContext | null | undefined,
  sourceHostAvailability: readonly TaskSourceHostAvailability[] | undefined
): AutomationTargetAvailability | null {
  if (!sourceContext) {
    return null
  }
  const availability = sourceHostAvailability?.find(
    (entry) => entry.hostId === sourceContext.hostId
  )
  if (!availability) {
    return null
  }
  const providerLabel = getAutomationSourceProviderLabel(sourceContext.provider)
  switch (availability.reason) {
    case undefined:
      break
    case 'missing-provider-auth':
      return unavailable(
        'source-auth-needed',
        `Connect the saved ${providerLabel} source account before running manually.`
      )
    case 'unavailable-source-tool':
      return unavailable(
        'source-tool-unavailable',
        `Install or configure the ${providerLabel} source tool before running manually.`
      )
    case 'unsupported-provider':
    case 'missing-task-source-capability':
      return unavailable(
        'source-provider-unsupported',
        `The saved ${providerLabel} source is not supported on this automation host.`
      )
    case 'checking-task-source-capability':
      return unavailable(
        'source-host-unavailable',
        `Checking the saved ${providerLabel} source host before running manually.`
      )
  }
  if (
    availability.health === 'disconnected' ||
    availability.health === 'blocked' ||
    availability.health === 'error' ||
    availability.status === 'disconnected' ||
    availability.status === 'auth-failed' ||
    availability.status === 'reconnection-failed' ||
    availability.status === 'error'
  ) {
    return unavailable(
      'source-host-unavailable',
      `Reconnect the saved ${providerLabel} source host before running manually.`
    )
  }
  if (
    availability.health === 'connecting' ||
    availability.status === 'connecting' ||
    availability.status === 'deploying-relay' ||
    availability.status === 'reconnecting'
  ) {
    return unavailable(
      'source-host-unavailable',
      `The saved ${providerLabel} source host is still connecting.`
    )
  }
  return null
}

function getAutomationSourceProviderLabel(provider: TaskSourceContext['provider']): string {
  switch (provider) {
    case 'github':
      return 'GitHub'
    case 'gitlab':
      return 'GitLab'
    case 'bitbucket':
      return 'Bitbucket'
    case 'linear':
      return 'Linear'
    case 'jira':
      return 'Jira'
  }
}

export function getAutomationSshTargetId(automation: Automation, repo: Repo): string | null {
  const parsedHost = parseExecutionHostId(automation.runContext?.hostId)
  if (parsedHost?.kind === 'ssh') {
    return parsedHost.targetId
  }
  if (automation.executionTargetType === 'ssh' && automation.executionTargetId.trim()) {
    return automation.executionTargetId
  }
  return repo.connectionId?.trim() || null
}

export function unavailable(
  reason: Exclude<AutomationTargetAvailability['reason'], 'available'>,
  message: string
): AutomationTargetAvailability {
  return { canRunNow: false, reason, message }
}
