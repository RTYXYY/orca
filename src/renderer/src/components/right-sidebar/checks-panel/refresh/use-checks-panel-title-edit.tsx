import React, { useCallback } from 'react'
import { forgeOwnerHostIdForWorkspace } from '@/runtime/source-control/forge/forge-credential-target'
import { gitLabApiFor } from '@/runtime/repository-gitlab/gitlab-owner-api'
import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { codeHostErrorText } from '@/lib/source-control/remote/code-host-error-copy'
import type { ChecksPanelContextState } from '../review-state/use-checks-panel-context-state'
import type { ChecksPanelControllerState } from '../panel/use-checks-panel-controller-state'

type ChecksPanelTitleEditInput = Pick<
  ChecksPanelContextState,
  'activeReview' | 'pr' | 'clearTitleInputFocusTimer'
> &
  Pick<
    ChecksPanelControllerState,
    | 'activeWorktree'
    | 'panelContextKey'
    | 'repo'
    | 'titleDraft'
    | 'setEditingTitle'
    | 'setTitleDraft'
    | 'setTitleSaving'
    | 'titleInputFocusTimerRef'
    | 'titleInputRef'
    | 'mountedRef'
    | 'panelContextKeyRef'
  > & {
    refreshHostedReviewAfterMutation: () => Promise<void>
  }

export function useChecksPanelTitleEdit(model: ChecksPanelTitleEditInput) {
  const {
    activeReview,
    activeWorktree,
    repo,
    pr,
    titleDraft,
    panelContextKey,
    mountedRef,
    panelContextKeyRef,
    refreshHostedReviewAfterMutation,
    clearTitleInputFocusTimer,
    setTitleDraft,
    setEditingTitle,
    setTitleSaving,
    titleInputFocusTimerRef,
    titleInputRef
  } = model
  const handleStartEdit = useCallback(() => {
    if (!activeReview) {
      return
    }
    // Data Center has no wired title-edit API; GitHub/GitLab paths own the editor.
    if (activeReview.provider === 'bitbucket') {
      return
    }
    setTitleDraft(activeReview.title)
    setEditingTitle(true)
    clearTitleInputFocusTimer()
    titleInputFocusTimerRef.current = setTimeout(() => {
      titleInputFocusTimerRef.current = null
      titleInputRef.current?.focus()
    }, 0)
  }, [
    activeReview,
    clearTitleInputFocusTimer,
    setEditingTitle,
    titleInputFocusTimerRef,
    setTitleDraft,
    titleInputRef.current
  ])

  const handleCancelEdit = useCallback(() => {
    clearTitleInputFocusTimer()
    setEditingTitle(false)
    setTitleDraft('')
  }, [clearTitleInputFocusTimer, setEditingTitle, setTitleDraft])

  const handleSaveTitle = useCallback(async () => {
    const nextTitle = titleDraft.trim()
    if (!repo || !activeReview || !nextTitle || nextTitle === activeReview.title) {
      clearTitleInputFocusTimer()
      setEditingTitle(false)
      return
    }
    const failedMessage = translate(
      'taskProviders.linear.titleUpdateFailed',
      'Failed to update title'
    )
    const requestContextKey = panelContextKey
    let saved = false
    setTitleSaving(true)
    try {
      if (activeReview.provider === 'gitlab') {
        const selector = {
          repoPath: repo.path,
          repoId: repo.id,
          repoOwnerExecutionHostId: forgeOwnerHostIdForWorkspace(repo, activeWorktree)
        }
        const result = await gitLabApiFor(selector).updateMR({
          ...selector,
          iid: activeReview.number,
          projectRef: activeReview.gitlabProject,
          updates: { title: nextTitle }
        })
        saved = result.ok
        if (!result.ok) {
          toast.error(codeHostErrorText(result))
        }
      } else {
        saved =
          pr !== null &&
          (await window.api.gh.updatePRTitle({
            repoPath: repo.path,
            repoId: repo.id,
            prNumber: pr.number,
            title: nextTitle,
            prRepo: pr.prRepo ?? null
          }))
        if (!saved) {
          toast.error(failedMessage)
        }
      }
    } catch {
      toast.error(failedMessage)
    } finally {
      clearTitleInputFocusTimer()
      // Why: the panel may show another review by now, whose own edit must stay open.
      if (mountedRef.current && panelContextKeyRef.current === requestContextKey) {
        setTitleSaving(false)
        if (saved) {
          setEditingTitle(false)
        }
      }
      await refreshHostedReviewAfterMutation().catch(() => {})
    }
  }, [
    activeReview,
    activeWorktree,
    repo,
    pr,
    titleDraft,
    refreshHostedReviewAfterMutation,
    clearTitleInputFocusTimer,
    mountedRef,
    panelContextKey,
    panelContextKeyRef,
    setEditingTitle,
    setTitleSaving
  ])

  const handleTitleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter') {
        e.preventDefault()
        void handleSaveTitle()
      } else if (e.key === 'Escape') {
        handleCancelEdit()
      }
    },
    [handleSaveTitle, handleCancelEdit]
  )
  return { handleStartEdit, handleCancelEdit, handleSaveTitle, handleTitleKeyDown }
}

export type ChecksPanelTitleEditState = ReturnType<typeof useChecksPanelTitleEdit>
