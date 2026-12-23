import { getRepoExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import { useChecksDetailTimer } from './use-checks-detail-timer'
import {
  fetchGitLabDetailsForPolling,
  fetchBitbucketDetailsForPolling
} from './checks-panel-hosted-review-polling'
import {
  ChecksDetailPollingPolicy,
  nextChecksPollBackoffMs
} from '../../../../../../shared/github/checks/checks-detail-polling-policy'
import { useCallback, useEffect, useRef, useState } from 'react'
import { runWithFinally } from '@/lib/run-with-finally'
import { checksPanelAsyncResultKey } from './checks-panel-async-result-key'
import type { ChecksPanelContextState } from '../review-state/use-checks-panel-context-state'
import type { ChecksPanelControllerState } from '../panel/use-checks-panel-controller-state'
import type { ChecksPanelComposerState } from '../review-actions/use-checks-panel-composer-state'
import { checksPanelLoadErrorMessage } from '../review-data/checks-panel-forge-owner'
import { isWslDistroNotRunningRefusal } from '../../../../../../shared/remote-runtime/wsl-hosts/wsl-distro-not-running-refusal'
import type { GitLabProjectRef } from '../../../../../../shared/gitlab/gitlab-types'

export type ChecksPanelPollingModel = Pick<
  ChecksPanelContextState,
  | 'activeBitbucketReview'
  | 'activeGitLabReview'
  | 'hostedReviewCacheKey'
  | 'pr'
  | 'prCacheKey'
  | 'prNumber'
> &
  Pick<
    ChecksPanelControllerState,
    | 'asyncResultKeyRef'
    | 'activeWorktree'
    | 'branch'
    | 'fetchPRChecks'
    | 'isPanelVisible'
    | 'pollIntervalRef'
    | 'prevChecksRef'
    | 'repo'
    | 'setChecks'
    | 'setChecksError'
    | 'setChecksLoading'
    | 'setComments'
    | 'setCommentsError'
    | 'setCommentsLoading'
    | 'gitLabProjectRefRef'
  > &
  Pick<ChecksPanelComposerState, 'isCurrentAsyncResult'>

export type ChecksPanelPollingInput = ChecksPanelPollingModel

export function useChecksPanelPolling(model: ChecksPanelPollingInput) {
  const modelRef = useRef(model)
  const [policy] = useState(() => new ChecksDetailPollingPolicy())
  const policyRef = useRef(policy)
  useEffect(() => {
    modelRef.current = model
  })
  const {
    activeGitLabReview,
    activeBitbucketReview,
    pr,
    prNumber,
    prCacheKey,
    branch,
    repo,
    hostedReviewCacheKey
  } = model
  const requestIdentity = JSON.stringify([
    repo?.id,
    repo?.path,
    repo?.executionHostId,
    repo?.connectionId,
    model.activeWorktree?.hostId,
    branch,
    activeGitLabReview ? 'gitlab' : activeBitbucketReview ? 'bitbucket' : 'github',
    activeGitLabReview?.number ?? activeBitbucketReview?.number ?? prNumber,
    activeGitLabReview?.headSha ?? activeBitbucketReview?.headSha ?? pr?.headSha,
    activeGitLabReview?.gitlabProject?.host,
    activeGitLabReview?.gitlabProject?.path,
    pr?.prRepo?.owner,
    pr?.prRepo?.repo,
    pr?.prRepo?.host,
    activeGitLabReview || activeBitbucketReview ? hostedReviewCacheKey : prCacheKey
  ])
  const gitLabDetailsLoadingGenerationRef = useRef(0)
  const fetchChecks = useCallback(
    async ({
      force = false,
      prNumberOverride,
      wakeWslDistro = false,
      background = false
    }: {
      force?: boolean
      prNumberOverride?: number | null
      /** Refresh or a check action: a user act that may start a stopped WSL distro. */
      wakeWslDistro?: boolean
      /** The panel's own timer: a paired host may answer from its last read at its cadence. */
      background?: boolean
    } = {}) => {
      const {
        repo,
        prNumber,
        branch,
        pr,
        prCacheKey,
        fetchPRChecks,
        isCurrentAsyncResult,
        setChecksLoading,
        setChecks,
        setChecksError,
        pollIntervalRef,
        prevChecksRef
      } = modelRef.current
      const targetPRNumber = prNumberOverride ?? prNumber
      if (!repo || !targetPRNumber) {
        return
      }
      setChecksLoading(true)
      await runWithFinally(
        async () => {
          try {
            const requestKey = checksPanelAsyncResultKey(
              prCacheKey,
              branch,
              targetPRNumber,
              pr?.prRepo,
              pr?.headSha
            )
            const result = await fetchPRChecks(
              repo.path,
              targetPRNumber,
              branch,
              pr?.headSha,
              pr?.prRepo,
              {
                force,
                throwOnError: true,
                repoId: repo.id,
                repoOwnerExecutionHostId: getRepoExecutionHostId(repo),
                ...(wakeWslDistro ? { wakeWslDistro: true } : {}),
                ...(background ? { background: true } : {})
              }
            )
            if (!isCurrentAsyncResult(requestKey)) {
              return
            }
            setChecks(result)

            // Unchanged details back off; a changed result restores the selected cadence.
            const signature = policyRef.current.accept(result)
            pollIntervalRef.current = nextChecksPollBackoffMs(
              pollIntervalRef.current,
              signature === prevChecksRef.current ? 'unchanged' : 'changed'
            )
            prevChecksRef.current = signature
          } catch (err) {
            if (
              !isCurrentAsyncResult(
                checksPanelAsyncResultKey(
                  prCacheKey,
                  branch,
                  targetPRNumber,
                  pr?.prRepo,
                  pr?.headSha
                )
              )
            ) {
              return
            }
            // A stopped WSL distro is refused, not failed: the shown checks stay, Refresh starts it.
            if (!isWslDistroNotRunningRefusal(err)) {
              console.warn('Failed to fetch PR checks:', err)
            }
            setChecksError(checksPanelLoadErrorMessage(err, getRepoExecutionHostId(repo)))
            policyRef.current.fail()
            pollIntervalRef.current = nextChecksPollBackoffMs(pollIntervalRef.current, 'failed')
          }
        },
        () => {
          if (
            isCurrentAsyncResult(
              checksPanelAsyncResultKey(prCacheKey, branch, targetPRNumber, pr?.prRepo, pr?.headSha)
            )
          ) {
            setChecksLoading(false)
          }
        }
      )
    },
    []
  )

  const fetchGitLabDetails = useCallback(
    async (
      args: {
        mrNumberOverride?: number | null
        headShaOverride?: string | null
        projectRefOverride?: GitLabProjectRef
        commitAsCurrent?: boolean
        isRequestCurrent?: () => boolean
        background?: boolean
      } = {}
    ) => {
      await fetchGitLabDetailsForPolling({
        ...args,
        commitAsCurrent: args.commitAsCurrent ?? false,
        background: args.background ?? false,
        model: modelRef.current,
        gitLabDetailsLoadingGenerationRef,
        policyRef
      })
    },
    []
  )

  const bitbucketDetailsLoadingGenerationRef = useRef(0)
  const fetchBitbucketDetails = useCallback(
    async (
      args: {
        prNumberOverride?: number | null
        isRequestCurrent?: () => boolean
        commitAsCurrent?: boolean
      } = {}
    ) => {
      await fetchBitbucketDetailsForPolling({
        ...args,
        commitAsCurrent: args.commitAsCurrent ?? false,
        model: modelRef.current,
        bitbucketDetailsLoadingGenerationRef
      })
    },
    []
  )

  useChecksDetailTimer({
    model,
    modelRef,
    policyRef,
    requestIdentity,
    fetchChecks,
    fetchGitLabDetails,
    fetchBitbucketDetails
  })

  return { fetchChecks, fetchGitLabDetails, fetchBitbucketDetails }
}

export type ChecksPanelPollingState = ReturnType<typeof useChecksPanelPolling>
