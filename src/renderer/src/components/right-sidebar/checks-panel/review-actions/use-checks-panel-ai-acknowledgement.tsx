import { useCallback, useLayoutEffect, useRef } from 'react'
import { toast } from 'sonner'
import { mergePRCommentIntoList } from '@/store/github/comments/pr-comment-cache'
import {
  acknowledgePRCommentsAfterAiLaunch,
  attachPRReviewReplyParent,
  canPostPRReviewThreadReply,
  checksPanelReviewStableKey,
  hasPRCommentGroupNeedingReply,
  resolvePRReviewReplyThreadId,
  setPendingPRCommentAiAck,
  takePendingPRCommentAiAck
} from '../comments/pr-comments-ai-launch-ack'
import type { ChecksPanelControllerState } from '../panel/use-checks-panel-controller-state'
import type { ChecksPanelReviewDataState } from '../review-data/use-checks-panel-review-data'
import type { ChecksPanelPollingState } from '../refresh/use-checks-panel-polling'
import { buildSnapshottedThreadResolver } from '../comments/pr-comment-snapshotted-thread-resolver'
import { markPRCommentThreadResolved } from '@/lib/source-control/review/comments/pr-comment-thread-resolution'
import { resolveGitLabMRDiscussionForChecks } from '../review-data/gitlab-review-client'
import {
  addBitbucketReviewComment,
  replyToBitbucketReviewComment
} from '../bitbucket-review-client'
import { clearPRCommentsListSelection } from '../comments/pr-comments-list-selection'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import { translate } from '@/i18n/i18n'
import { useTranslate } from '@/i18n/use-translate'
import type { ChecksAgentComposerState } from '../panel/panel-state-types'
import type { ChecksPanelReview } from '../review-state/checks-panel-review'
import { codeHostErrorText } from '@/lib/source-control/remote/code-host-error-copy'

type ChecksPanelAiAcknowledgementInput = Pick<
  ChecksPanelControllerState,
  | 'addPRConversationComment'
  | 'addPRReviewCommentReply'
  | 'asyncResultKeyRef'
  | 'commentsRef'
  | 'claimedCommentResolutionRef'
  | 'commentsSelectionClearTokenRef'
  | 'pendingCommentResolutionRef'
  | 'resolveReviewThread'
  | 'setCommentResolutionAckBusyNow'
  | 'setComments'
  | 'setCommentsSelectionClearRequest'
  | 'commentResolutionLaunchAcceptedRef'
> &
  Pick<ChecksPanelReviewDataState, 'fetchComments'> &
  Pick<ChecksPanelPollingState, 'fetchGitLabDetails' | 'fetchBitbucketDetails'>

export function useChecksPanelAiAcknowledgement(model: ChecksPanelAiAcknowledgementInput) {
  const t = useTranslate()
  const {
    addPRConversationComment,
    addPRReviewCommentReply,
    asyncResultKeyRef,
    claimedCommentResolutionRef,
    commentsRef,
    commentsSelectionClearTokenRef,
    fetchComments,
    fetchGitLabDetails,
    fetchBitbucketDetails,
    pendingCommentResolutionRef,
    resolveReviewThread,
    setCommentResolutionAckBusyNow,
    setComments,
    setCommentsSelectionClearRequest,
    commentResolutionLaunchAcceptedRef
  } = model
  const clearSentCommentSelection = useCallback(
    (reviewContextKey: string): void => {
      clearPRCommentsListSelection(reviewContextKey)
      commentsSelectionClearTokenRef.current += 1
      setCommentsSelectionClearRequest({
        contextKey: reviewContextKey,
        token: commentsSelectionClearTokenRef.current
      })
    },
    [commentsSelectionClearTokenRef, setCommentsSelectionClearRequest]
  )

  const refreshCommentsAfterBulkResolve = useCallback(
    async (provider: ChecksPanelReview['provider']): Promise<void> => {
      if (provider === 'gitlab') {
        await fetchGitLabDetails({ commitAsCurrent: true })
        return
      }
      if (provider === 'bitbucket') {
        await fetchBitbucketDetails({ commitAsCurrent: true })
        return
      }
      await fetchComments({ force: true, userRefresh: true })
    },
    [fetchComments, fetchGitLabDetails, fetchBitbucketDetails]
  )

  const refreshCommentsRef = useRef(refreshCommentsAfterBulkResolve)
  useLayoutEffect(() => {
    refreshCommentsRef.current = refreshCommentsAfterBulkResolve
  }, [refreshCommentsAfterBulkResolve])

  const resolveSelectedThreadsAfterLaunch = useCallback(
    async (resolution: NonNullable<ChecksAgentComposerState['commentResolution']>) => {
      clearSentCommentSelection(resolution.reviewContextKey)
      // Ignore headSha churn; abort only when the user leaves this review/panel.
      const launchStableKey = checksPanelReviewStableKey(resolution.reviewContextKey)
      // Host calls keep the snapshotted target; gate UI writes so resolves cannot appear in another review.
      const isPanelStillOnLaunchReview = (): boolean =>
        checksPanelReviewStableKey(asyncResultKeyRef.current) === launchStableKey
      const githubTarget = resolution.githubTarget
      const bitbucketTarget = resolution.bitbucketTarget
      const canReplyOnHost =
        (resolution.provider === 'github' && githubTarget != null) ||
        (resolution.provider === 'bitbucket' && bitbucketTarget != null)
      // Only GitHub supports fixing replies; missing targets matter only when selected comments need replies.
      let lastHostError =
        resolution.provider === 'github' &&
        githubTarget == null &&
        hasPRCommentGroupNeedingReply(resolution.selectedGroups)
          ? translate(
              'auto.components.right.sidebar.ChecksPanel.7e4b2a19c0',
              'Could not resolve the GitHub PR to reply on.'
            )
          : undefined
      const resolveSnapshottedThread = buildSnapshottedThreadResolver({
        provider: resolution.provider,
        githubResolveTarget: resolution.githubResolveTarget,
        gitlabTarget: resolution.gitlabTarget,
        bitbucketTarget: resolution.bitbucketTarget,
        resolveReviewThread,
        resolveGitLabDiscussion: resolveGitLabMRDiscussionForChecks,
        isPanelStillOnLaunchReview,
        onResolvedOptimistically: (threadId) => {
          setComments((prev) => markPRCommentThreadResolved(prev, threadId, true))
        },
        onResolveFailed: ({ threadId, error }) => {
          lastHostError =
            error ||
            translate(
              'auto.components.right.sidebar.ChecksPanel.430f1a62d4',
              'Could not resolve the selected thread on the host.'
            )
          console.warn('Post-launch thread resolve failed:', threadId, error)
        }
      })
      const counts = await acknowledgePRCommentsAfterAiLaunch({
        groups: resolution.selectedGroups,
        deps: {
          resolveThread: resolveSnapshottedThread,
          canReply: canReplyOnHost,
          replyInThread: async (comment, body) => {
            if (resolution.provider === 'bitbucket') {
              if (!bitbucketTarget || !canPostPRReviewThreadReply(comment)) {
                return false
              }
              try {
                const result = await replyToBitbucketReviewComment({
                  repo: {
                    id: bitbucketTarget.repoId,
                    path: bitbucketTarget.repoPath
                  } as unknown as Repo,
                  prNumber: bitbucketTarget.prNumber,
                  parentCommentId: comment.id,
                  body
                })
                if (result.ok) {
                  if (isPanelStillOnLaunchReview()) {
                    setComments((prev) =>
                      mergePRCommentIntoList(
                        prev,
                        attachPRReviewReplyParent(result.comment, comment)
                      )
                    )
                  }
                  return true
                }
                lastHostError = result.error
                console.warn('In-thread fixing reply failed:', result.error)
                return false
              } catch (err) {
                lastHostError = err instanceof Error ? err.message : String(err)
                console.warn('Failed to post in-thread fixing reply for review comment:', err)
                return false
              }
            }
            if (!githubTarget || !canPostPRReviewThreadReply(comment)) {
              return false
            }
            try {
              const parentThreadId =
                resolvePRReviewReplyThreadId({
                  parent: comment,
                  existingComments: commentsRef.current
                }) ?? comment.threadId
              const result = await addPRReviewCommentReply(
                githubTarget.repoPath,
                githubTarget.prNumber,
                comment.id,
                body,
                {
                  repoId: githubTarget.repoId,
                  repoOwnerExecutionHostId: githubTarget.ownerHostId,
                  prRepo: githubTarget.prRepo,
                  threadId: parentThreadId,
                  path: comment.path,
                  line: comment.line
                }
              )
              if (result.ok) {
                // Attach threadId/path because API omissions would otherwise leave optimistic replies outside their parent.
                if (isPanelStillOnLaunchReview()) {
                  setComments((prev) =>
                    mergePRCommentIntoList(
                      prev,
                      attachPRReviewReplyParent(result.comment, {
                        ...comment,
                        threadId: parentThreadId
                      })
                    )
                  )
                }
                return true
              }
              lastHostError = codeHostErrorText(result)
              console.warn('In-thread fixing reply failed:', result.error)
              return false
            } catch (err) {
              lastHostError = err instanceof Error ? err.message : String(err)
              console.warn('Failed to post in-thread fixing reply for review comment:', err)
              return false
            }
          },
          // Conversation/review-summary comments lack nested replies; combine their acknowledgements into one body.
          replyAsConversation: async (body) => {
            if (resolution.provider === 'bitbucket') {
              if (!bitbucketTarget) {
                return false
              }
              try {
                const result = await addBitbucketReviewComment({
                  repo: {
                    id: bitbucketTarget.repoId,
                    path: bitbucketTarget.repoPath
                  } as unknown as Repo,
                  prNumber: bitbucketTarget.prNumber,
                  body
                })
                if (result.ok) {
                  if (isPanelStillOnLaunchReview()) {
                    await refreshCommentsRef.current('bitbucket')
                  }
                  return true
                }
                lastHostError = result.error
                console.warn('Conversation fixing reply failed:', result.error)
                return false
              } catch (err) {
                lastHostError = err instanceof Error ? err.message : String(err)
                console.warn('Failed to post conversation fixing reply for review comment:', err)
                return false
              }
            }
            if (!githubTarget) {
              return false
            }
            try {
              const result = await addPRConversationComment(
                githubTarget.repoPath,
                githubTarget.prNumber,
                body,
                {
                  repoId: githubTarget.repoId,
                  repoOwnerExecutionHostId: githubTarget.ownerHostId,
                  prRepo: githubTarget.prRepo
                }
              )
              if (result.ok) {
                if (isPanelStillOnLaunchReview()) {
                  setComments((prev) => mergePRCommentIntoList(prev, result.comment))
                }
                return true
              }
              lastHostError = codeHostErrorText(result)
              console.warn('Conversation fixing reply failed:', result.error)
              return false
            } catch (err) {
              lastHostError = err instanceof Error ? err.message : String(err)
              console.warn('Failed to post conversation fixing reply for review comment:', err)
              return false
            }
          }
        }
      })

      if (isPanelStillOnLaunchReview()) {
        await refreshCommentsRef.current(resolution.provider)
      }

      if (counts.failed > 0) {
        toast.error(
          translate(
            'auto.components.right.sidebar.ChecksPanel.3b7d0e95c2',
            'Started the agent. Threads resolved: {{value0}}, failed: {{value1}}.{{value2}}',
            {
              value0: counts.resolved,
              value1: counts.failed,
              value2: lastHostError ? ` ${lastHostError}` : ''
            }
          )
        )
        return
      }
      toast.success(
        counts.resolved > 0
          ? translate(
              'auto.components.right.sidebar.ChecksPanel.9e41c7a6d8',
              'Started the agent. Threads resolved: {{value0}}.',
              { value0: counts.resolved }
            )
          : translate('auto.components.right.sidebar.ChecksPanel.6f2a8d13b4', 'Started the agent.')
      )
    },
    [
      addPRConversationComment,
      addPRReviewCommentReply,
      asyncResultKeyRef,
      clearSentCommentSelection,
      commentsRef,
      resolveReviewThread,
      setComments
    ]
  )

  const commentLaunchCallbacks = (
    resolution: NonNullable<ChecksAgentComposerState['commentResolution']>
  ) => {
    let delivered = false
    return {
      onLaunchAccepted: () => {
        takePendingPRCommentAiAck(resolution)
        if (pendingCommentResolutionRef.current === resolution) {
          pendingCommentResolutionRef.current = null
        }
        claimedCommentResolutionRef.current = resolution
        commentResolutionLaunchAcceptedRef.current = true
        setCommentResolutionAckBusyNow(true)
      },
      onLaunchAborted: () => {
        if (claimedCommentResolutionRef.current === resolution) {
          claimedCommentResolutionRef.current = null
        }
        commentResolutionLaunchAcceptedRef.current = false
        pendingCommentResolutionRef.current = resolution
        setPendingPRCommentAiAck(resolution)
        setCommentResolutionAckBusyNow(false)
      },
      onLaunched: () => {
        if (delivered) {
          return
        }
        delivered = true
        takePendingPRCommentAiAck(resolution)
        if (pendingCommentResolutionRef.current === resolution) {
          pendingCommentResolutionRef.current = null
        }
        if (claimedCommentResolutionRef.current === resolution) {
          claimedCommentResolutionRef.current = null
        }
        commentResolutionLaunchAcceptedRef.current = false
        setCommentResolutionAckBusyNow(true)
        void resolveSelectedThreadsAfterLaunch(resolution)
          .catch((err) => {
            console.warn('Failed to resolve selected review threads after AI launch:', err)
            toast.error(
              t(
                'auto.components.right.sidebar.ChecksPanel.d84c2f0e61',
                'Started the agent, but could not resolve the selected threads.'
              )
            )
          })
          .finally(() => setCommentResolutionAckBusyNow(false))
      }
    }
  }
  return {
    clearSentCommentSelection,
    refreshCommentsAfterBulkResolve,
    resolveSelectedThreadsAfterLaunch,
    commentLaunchCallbacks
  }
}

export type ChecksPanelAiAcknowledgementState = ReturnType<typeof useChecksPanelAiAcknowledgement>
