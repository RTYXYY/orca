import { getRepoExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import {
  gitLabPipelineJobsToPRChecks,
  gitLabPipelineToPRCheck
} from '../../../../../../shared/source-control/checks/gitlab/gitlab-pipeline-checks'
import {
  fetchGitLabMRDetailsForChecks,
  gitLabMRCommentsToPRComments
} from '../review-data/gitlab-review-client'
import { bitbucketReviewToPRChecks, fetchBitbucketReviewComments } from '../bitbucket-review-client'
import { checksPanelLoadErrorMessage } from '../review-data/checks-panel-forge-owner'
import { forgeOwnerHostIdForWorkspace } from '@/runtime/source-control/forge/forge-credential-target'
import { isWslDistroNotRunningRefusal } from '../../../../../../shared/remote-runtime/wsl-hosts/wsl-distro-not-running-refusal'
import { runWithFinally } from '@/lib/run-with-finally'
import type { ChecksDetailPollingPolicy } from '../../../../../../shared/github/checks/checks-detail-polling-policy'
import type { ChecksPanelPollingModel } from './use-checks-panel-polling'
import { checksPanelHostedReviewAsyncResultKey } from './checks-panel-async-result-key'
import { nextChecksPollBackoffMs } from '../../../../../../shared/github/checks/checks-detail-polling-policy'
import { translate } from '@/i18n/i18n'
import type { GitLabProjectRef } from '../../../../../../shared/gitlab/gitlab-types'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import type { Worktree } from '../../../../../../shared/worktree/types'
import type { HostedReviewInfo } from '../../../../../../shared/source-control/hosted-review/hosted-review-contracts'

/** GitLab MR details read owned by the polling hook; the refs pace concurrent reads. */
export async function fetchGitLabDetailsForPolling(args: {
  mrNumberOverride?: number | null
  headShaOverride?: string | null
  projectRefOverride?: GitLabProjectRef
  commitAsCurrent: boolean
  isRequestCurrent?: () => boolean
  background: boolean
  model: {
    activeGitLabReview: (HostedReviewInfo & { provider: 'gitlab' }) | null
    repo: Repo | null | undefined
    branch: string | null
    hostedReviewCacheKey: string
    asyncResultKeyRef: { current: string | null }
    activeWorktree: Worktree | null | undefined
    isCurrentAsyncResult: (key: string) => boolean
    gitLabProjectRefRef: { current: GitLabProjectRef | null }
    pollIntervalRef: { current: number | null }
    prevChecksRef: { current: string | null }
  } & ChecksPanelPollingModel
  gitLabDetailsLoadingGenerationRef: { current: number }
  policyRef: { current: ChecksDetailPollingPolicy }
}): Promise<void> {
  const {
    mrNumberOverride,
    headShaOverride,
    projectRefOverride,
    commitAsCurrent,
    isRequestCurrent,
    background
  } = args
  const {
    activeGitLabReview,
    repo,
    branch,
    hostedReviewCacheKey,
    asyncResultKeyRef,
    activeWorktree,
    isCurrentAsyncResult,
    gitLabProjectRefRef,
    setChecks,
    setChecksError,
    setChecksLoading,
    setComments,
    setCommentsError,
    setCommentsLoading,
    pollIntervalRef,
    prevChecksRef
  } = args.model
  const targetMRNumber = mrNumberOverride ?? activeGitLabReview?.number ?? null
  // Why: the project must belong to the same review as the iid; a missing one stays out of the payload.
  const targetProjectRef =
    mrNumberOverride == null ? activeGitLabReview?.gitlabProject : projectRefOverride
  const targetHeadSha =
    headShaOverride === undefined ? (activeGitLabReview?.headSha ?? null) : headShaOverride
  if (!repo || !targetMRNumber) {
    return
  }
  const requestKey = checksPanelHostedReviewAsyncResultKey(
    hostedReviewCacheKey,
    branch,
    'gitlab',
    targetMRNumber,
    targetProjectRef,
    targetHeadSha
  )
  // Without commitAsCurrent the caller only reads for the selected review; skip a target the panel doesn't own.
  if (isRequestCurrent?.() === false || (!commitAsCurrent && !isCurrentAsyncResult(requestKey))) {
    return
  }
  if (commitAsCurrent) {
    asyncResultKeyRef.current = requestKey
  }
  const loadingGeneration = args.gitLabDetailsLoadingGenerationRef.current + 1
  args.gitLabDetailsLoadingGenerationRef.current = loadingGeneration
  setChecksLoading(true)
  setCommentsLoading(true)
  const reportGitLabError = (err: unknown): void => {
    if (isRequestCurrent?.() === false || !isCurrentAsyncResult(requestKey)) {
      return
    }
    if (!isWslDistroNotRunningRefusal(err)) {
      console.warn('Failed to fetch GitLab MR checks:', err)
    }
    // One MR details request contains both pipeline and discussion; report failure for both.
    const message = checksPanelLoadErrorMessage(err, getRepoExecutionHostId(repo))
    setChecksError(message)
    setCommentsError(message)
    args.policyRef.current.fail()
    pollIntervalRef.current = nextChecksPollBackoffMs(pollIntervalRef.current, 'failed')
  }
  await runWithFinally(
    async () => {
      try {
        const details = await fetchGitLabMRDetailsForChecks({
          repoPath: repo.path,
          repoId: repo.id,
          iid: targetMRNumber,
          repoOwnerExecutionHostId: forgeOwnerHostIdForWorkspace(repo, activeWorktree),
          projectRef: targetProjectRef,
          background
        })
        if (isRequestCurrent?.() === false || !isCurrentAsyncResult(requestKey)) {
          return
        }
        if (details === null) {
          reportGitLabError(new Error('GitLab MR details are unavailable'))
          return
        }
        gitLabProjectRefRef.current = details.item.projectRef ?? null
        const result = gitLabPipelineJobsToPRChecks(details.pipelineJobs ?? [])
        const pipelineCheck = details.pipeline
          ? gitLabPipelineToPRCheck(
              details.pipeline,
              translate('auto.components.GitLabItemDialog.02cbe2de44', 'Pipeline'),
              details.headSha
            )
          : null
        setChecks(result, pipelineCheck)
        setComments(gitLabMRCommentsToPRComments(details?.comments))
        const signature = args.policyRef.current.accept(result, pipelineCheck)
        pollIntervalRef.current = nextChecksPollBackoffMs(
          pollIntervalRef.current,
          signature === prevChecksRef.current ? 'unchanged' : 'changed'
        )
        prevChecksRef.current = signature
      } catch (err) {
        reportGitLabError(err)
      }
    },
    () => {
      if (
        args.gitLabDetailsLoadingGenerationRef.current === loadingGeneration &&
        isCurrentAsyncResult(requestKey)
      ) {
        setChecksLoading(false)
        setCommentsLoading(false)
      }
    }
  )
}

/** Bitbucket Data Center PR comments read owned by the polling hook. */
export async function fetchBitbucketDetailsForPolling(args: {
  prNumberOverride?: number | null
  isRequestCurrent?: () => boolean
  commitAsCurrent: boolean
  model: {
    activeBitbucketReview: (HostedReviewInfo & { provider: 'bitbucket' }) | null
    repo: Repo | null | undefined
    branch: string | null
    hostedReviewCacheKey: string
    asyncResultKeyRef: { current: string | null }
    isCurrentAsyncResult: (key: string) => boolean
  } & ChecksPanelPollingModel
  bitbucketDetailsLoadingGenerationRef: { current: number }
}): Promise<void> {
  const { prNumberOverride, isRequestCurrent, commitAsCurrent } = args
  const {
    activeBitbucketReview,
    repo,
    branch,
    hostedReviewCacheKey,
    asyncResultKeyRef,
    isCurrentAsyncResult,
    setChecks,
    setChecksLoading,
    setComments,
    setCommentsError,
    setCommentsLoading
  } = args.model
  const targetPRNumber = prNumberOverride ?? activeBitbucketReview?.number ?? null
  if (!repo || !targetPRNumber) {
    return
  }
  const requestKey = checksPanelHostedReviewAsyncResultKey(
    hostedReviewCacheKey,
    branch,
    'bitbucket',
    targetPRNumber,
    undefined,
    activeBitbucketReview?.headSha ?? null
  )
  if (isRequestCurrent?.() === false) {
    return
  }
  if (commitAsCurrent) {
    asyncResultKeyRef.current = requestKey
  }
  const loadingGeneration = args.bitbucketDetailsLoadingGenerationRef.current + 1
  args.bitbucketDetailsLoadingGenerationRef.current = loadingGeneration
  setChecksLoading(true)
  setCommentsLoading(true)
  try {
    const result = await fetchBitbucketReviewComments({
      repo,
      prNumber: targetPRNumber
    })
    if (isRequestCurrent?.() === false || !isCurrentAsyncResult(requestKey)) {
      return
    }
    if (!result.ok) {
      throw new Error(result.error)
    }
    setComments(result.comments)
    setChecks(activeBitbucketReview ? bitbucketReviewToPRChecks(activeBitbucketReview) : [])
  } catch (err) {
    if (isRequestCurrent?.() === false || !isCurrentAsyncResult(requestKey)) {
      return
    }
    console.warn('Failed to fetch Bitbucket PR details:', err)
    const message =
      err instanceof Error ? err.message : 'Failed to load Bitbucket pull request details.'
    setCommentsError(message)
  } finally {
    if (
      args.bitbucketDetailsLoadingGenerationRef.current === loadingGeneration &&
      isCurrentAsyncResult(requestKey)
    ) {
      setChecksLoading(false)
      setCommentsLoading(false)
    }
  }
}
