import { useCallback, useRef } from 'react'
import { bitbucketReviewToPRChecks, fetchBitbucketReviewComments } from '../bitbucket-review-client'
import { checksPanelHostedReviewAsyncResultKey } from './checks-panel-async-result-key'
import type { ChecksPanelPollingInput } from './use-checks-panel-polling'

export type FetchBitbucketDetails = (options?: {
  prNumberOverride?: number | null
  isRequestCurrent?: () => boolean
  commitAsCurrent?: boolean
}) => Promise<void>

// Bitbucket details load like GitLab's: generation + async-result keys keep stale reads from
// committing over a newer panel state.
export function useBitbucketDetailsFetch(modelRef: {
  current: ChecksPanelPollingInput
}): FetchBitbucketDetails {
  const bitbucketDetailsLoadingGenerationRef = useRef(0)
  return useCallback(
    async ({
      prNumberOverride,
      isRequestCurrent,
      commitAsCurrent = false
    }: {
      prNumberOverride?: number | null
      isRequestCurrent?: () => boolean
      commitAsCurrent?: boolean
    } = {}) => {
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
      } = modelRef.current
      const targetPRNumber = prNumberOverride ?? activeBitbucketReview?.number ?? null
      if (!repo || !targetPRNumber) {
        return
      }
      const requestKey = checksPanelHostedReviewAsyncResultKey(
        hostedReviewCacheKey,
        branch,
        'bitbucket',
        targetPRNumber,
        activeBitbucketReview?.headSha ?? null
      )
      if (isRequestCurrent?.() === false) {
        return
      }
      if (commitAsCurrent) {
        asyncResultKeyRef.current = requestKey
      }
      const loadingGeneration = bitbucketDetailsLoadingGenerationRef.current + 1
      bitbucketDetailsLoadingGenerationRef.current = loadingGeneration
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
          bitbucketDetailsLoadingGenerationRef.current === loadingGeneration &&
          isCurrentAsyncResult(requestKey)
        ) {
          setChecksLoading(false)
          setCommentsLoading(false)
        }
      }
    },
    [modelRef]
  )
}
