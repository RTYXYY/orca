import { getRepoExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import { useCallback, useEffect, useRef } from 'react'
import { ENTRY_REFRESH_GRACE_MS, shouldEntryRefresh } from './checks-entry-refresh'
import { refreshHostedReviewCard } from '@/store/slices/hosted-review/hosted-review-card-refresh'

import type { ChecksPanelContextState } from '../review-state/use-checks-panel-context-state'
import type { ChecksPanelControllerState } from '../panel/use-checks-panel-controller-state'
import type { ChecksPanelReviewState } from '../review-state/use-checks-panel-review-state'
import type { ChecksPanelPollingState } from './use-checks-panel-polling'
import type { ChecksPanelReviewDataState } from '../review-data/use-checks-panel-review-data'
import { useChecksPanelTitleEdit } from './use-checks-panel-title-edit'

type ChecksPanelEntryRefreshAndTitleActionsInput = Pick<
  ChecksPanelContextState,
  | 'activeBitbucketReview'
  | 'activeGitLabReview'
  | 'activeReview'
  | 'clearTitleInputFocusTimer'
  | 'fallbackGitHubPRNumber'
  | 'hostedReviewCacheKey'
  | 'isFolder'
  | 'isGitLabReviewContext'
  | 'linkedAzureDevOpsPR'
  | 'linkedBitbucketPR'
  | 'linkedGiteaPR'
  | 'linkedGitLabMR'
  | 'linkedPR'
  | 'pr'
  | 'prCacheKey'
  | 'prNumber'
> &
  Pick<
    ChecksPanelControllerState,
    | 'activeWorktree'
    | 'activeWorktreeId'
    | 'branch'
    | 'enqueueGitHubPRRefresh'
    | 'fetchHostedReviewForBranch'
    | 'fetchPRForBranch'
    | 'isPanelVisible'
    | 'mountedRef'
    | 'panelContextKey'
    | 'panelContextKeyRef'
    | 'pollIntervalRef'
    | 'prevChecksRef'
    | 'repo'
    | 'setEditingTitle'
    | 'setTitleDraft'
    | 'setTitleSaving'
    | 'titleDraft'
    | 'titleInputFocusTimerRef'
    | 'titleInputRef'
  > &
  Pick<ChecksPanelReviewState, 'checksFetchedAt' | 'commentsFetchedAt' | 'prFetchedAt'> &
  Pick<ChecksPanelPollingState, 'fetchChecks' | 'fetchGitLabDetails' | 'fetchBitbucketDetails'> &
  Pick<ChecksPanelReviewDataState, 'fetchComments'>

export function useChecksPanelEntryRefreshAndTitleActions(
  model: ChecksPanelEntryRefreshAndTitleActionsInput
) {
  const {
    activeBitbucketReview,
    activeGitLabReview,
    activeReview,
    activeWorktree,
    activeWorktreeId,
    branch,
    checksFetchedAt,
    clearTitleInputFocusTimer,
    commentsFetchedAt,
    enqueueGitHubPRRefresh,
    fallbackGitHubPRNumber,
    fetchChecks,
    fetchComments,
    fetchGitLabDetails,
    fetchBitbucketDetails,
    fetchHostedReviewForBranch,
    fetchPRForBranch,
    hostedReviewCacheKey,
    isFolder,
    isGitLabReviewContext,
    isPanelVisible,
    linkedAzureDevOpsPR,
    linkedBitbucketPR,
    linkedGiteaPR,
    linkedGitLabMR,
    linkedPR,
    mountedRef,
    panelContextKey,
    panelContextKeyRef,
    pollIntervalRef,
    pr,
    prCacheKey,
    prFetchedAt,
    prNumber,
    prevChecksRef,
    repo,
    setEditingTitle,
    setTitleDraft,
    setTitleSaving,
    titleDraft,
    titleInputFocusTimerRef,
    titleInputRef
  } = model
  const handleEntryRefresh = useCallback(
    (options: { refreshChecks: boolean; refreshComments: boolean }) => {
      if (!repo || !branch || !activeWorktreeId) {
        return
      }
      // Tab entry is automatic: preserve rate-limit guards and force only panes already known stale.
      if (activeBitbucketReview || isGitLabReviewContext) {
        void fetchHostedReviewForBranch(repo.path, branch, {
          force: true,
          repoId: repo.id,
          repoOwnerExecutionHostId: getRepoExecutionHostId(repo),
          linkedGitHubPR: linkedPR,
          fallbackGitHubPR: fallbackGitHubPRNumber,
          currentHeadOid: activeWorktree?.head ?? null,
          linkedGitLabMR,
          linkedBitbucketPR,
          linkedAzureDevOpsPR,
          linkedGiteaPR
        })
        // Tab entry is automatic, so it never starts a stopped WSL distro (E9); Refresh does.
        if (activeBitbucketReview) {
          void fetchBitbucketDetails({})
        } else if (activeGitLabReview) {
          void fetchGitLabDetails({ background: true })
        }
        return
      }
      enqueueGitHubPRRefresh(activeWorktreeId, 'active', 80)
      if (options.refreshChecks) {
        void fetchChecks({ force: true })
      }
      if (options.refreshComments) {
        void fetchComments({ force: true })
      }
    },
    [
      activeBitbucketReview,
      activeGitLabReview,
      activeWorktree?.head,
      activeWorktreeId,
      branch,
      enqueueGitHubPRRefresh,
      fallbackGitHubPRNumber,
      fetchBitbucketDetails,
      fetchChecks,
      fetchComments,
      fetchGitLabDetails,
      fetchHostedReviewForBranch,
      isGitLabReviewContext,
      linkedAzureDevOpsPR,
      linkedBitbucketPR,
      linkedGiteaPR,
      linkedGitLabMR,
      linkedPR,
      repo
    ]
  )

  // Check freshness on tab entry to catch external changes before TTL expiry; see docs/refresh-on-checks-tab.md.
  const entryKey =
    isPanelVisible && repo && !isFolder && branch
      ? `${activeWorktreeId ?? ''}::${
          activeGitLabReview || activeBitbucketReview ? hostedReviewCacheKey : prCacheKey
        }`
      : ''
  const lastEntryKeyRef = useRef<string>('')
  useEffect(() => {
    if (!entryKey) {
      // Reset on hide so closing/reopening the same PR still reevaluates freshness.
      lastEntryKeyRef.current = ''
      return
    }
    if (lastEntryKeyRef.current === entryKey) {
      return
    }
    lastEntryKeyRef.current = entryKey

    const now = Date.now()
    const stale = shouldEntryRefresh({
      prFetchedAt,
      checksFetchedAt,
      commentsFetchedAt,
      prNumber,
      now,
      graceMs: ENTRY_REFRESH_GRACE_MS
    })
    if (!stale) {
      return
    }
    const cutoff = now - ENTRY_REFRESH_GRACE_MS
    const refreshChecks =
      prNumber !== null && (checksFetchedAt === undefined || checksFetchedAt < cutoff)
    const refreshComments =
      prNumber !== null && (commentsFetchedAt === undefined || commentsFetchedAt < cutoff)

    // Reset the previous PR's backoff so this forced fetch establishes its own baseline.
    pollIntervalRef.current = 30_000
    prevChecksRef.current = ''
    handleEntryRefresh({ refreshChecks, refreshComments })
  }, [
    entryKey,
    prFetchedAt,
    checksFetchedAt,
    commentsFetchedAt,
    prNumber,
    handleEntryRefresh,
    pollIntervalRef,
    prevChecksRef
  ])

  const refreshHostedReviewAfterMutation = useCallback(async () => {
    if (!repo || !branch) {
      return
    }
    // The read must start after the write rather than join an older poll; its failure is not the write's.
    // Details read the panel's live model, so a write that settles after a repo/link switch must not reuse its MR number.
    const requestContextKey = panelContextKey
    const isRequestCurrent = (): boolean => panelContextKeyRef.current === requestContextKey
    const hostedProvider = activeReview?.provider
    if (hostedProvider === 'bitbucket' || hostedProvider === 'gitlab') {
      const refreshed = await refreshHostedReviewCard(fetchHostedReviewForBranch, {
        repoPath: repo.path,
        repoId: repo.id,
        repoOwnerExecutionHostId: getRepoExecutionHostId(repo),
        branch,
        currentHeadOid: activeWorktree?.head ?? null,
        userRefresh: true,
        linkedGitHubPR: linkedPR,
        fallbackGitHubPR: fallbackGitHubPRNumber,
        linkedGitLabMR,
        linkedBitbucketPR,
        linkedAzureDevOpsPR,
        linkedGiteaPR
      }).catch(() => null)
      const refreshedMatch = refreshed?.provider === hostedProvider ? refreshed : null
      if (refreshedMatch) {
        await (hostedProvider === 'bitbucket'
          ? fetchBitbucketDetails({ prNumberOverride: refreshedMatch.number })
          : fetchGitLabDetails({
              mrNumberOverride: refreshedMatch.number,
              headShaOverride: refreshedMatch.headSha,
              projectRefOverride: refreshedMatch.gitlabProject,
              // Why: not commitAsCurrent — an old or fallback MR must not claim the review the panel now shows; the
              // result-key check lets details land only on the selected review, and a new selection loads its own.
              isRequestCurrent
            }))
      }
      return
    }
    const refreshedPR = await fetchPRForBranch(repo.path, branch, {
      force: true,
      repoId: repo.id,
      repoOwnerExecutionHostId: getRepoExecutionHostId(repo),
      worktreeId: activeWorktreeId ?? undefined,
      linkedPRNumber: linkedPR,
      fallbackPRNumber: fallbackGitHubPRNumber,
      userRefresh: true
    })
    await refreshHostedReviewCard(fetchHostedReviewForBranch, {
      repoPath: repo.path,
      repoId: repo.id,
      repoOwnerExecutionHostId: getRepoExecutionHostId(repo),
      branch,
      currentHeadOid: activeWorktree?.head ?? null,
      userRefresh: true,
      linkedGitHubPR: linkedPR,
      fallbackGitHubPR: refreshedPR?.number ?? fallbackGitHubPRNumber,
      linkedGitLabMR,
      linkedBitbucketPR,
      linkedAzureDevOpsPR,
      linkedGiteaPR
    }).catch(() => null)
  }, [
    activeReview?.provider,
    activeWorktree?.head,
    activeWorktreeId,
    branch,
    fallbackGitHubPRNumber,
    fetchBitbucketDetails,
    fetchGitLabDetails,
    fetchHostedReviewForBranch,
    fetchPRForBranch,
    linkedAzureDevOpsPR,
    linkedBitbucketPR,
    linkedGiteaPR,
    linkedGitLabMR,
    linkedPR,
    panelContextKey,
    panelContextKeyRef,
    repo
  ])

  const titleEdit = useChecksPanelTitleEdit({
    activeReview,
    activeWorktree,
    repo,
    pr,
    titleDraft,
    panelContextKey,
    mountedRef,
    panelContextKeyRef,
    refreshHostedReviewAfterMutation,
    setTitleDraft,
    setEditingTitle,
    setTitleSaving,
    clearTitleInputFocusTimer,
    titleInputFocusTimerRef,
    titleInputRef
  })

  return {
    refreshHostedReviewAfterMutation,
    ...titleEdit
  }
}

export type ChecksPanelEntryRefreshAndTitleActionsState = ReturnType<
  typeof useChecksPanelEntryRefreshAndTitleActions
>
