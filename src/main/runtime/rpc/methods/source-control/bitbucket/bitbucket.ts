import { defineMethod } from '../../../core'
import { BitbucketConnectParams } from '../../../../../../shared/rpc-contract/source-control/bitbucket-params'
import {
  BitbucketAddPRTask,
  BitbucketMergePr,
  BitbucketPRComment,
  BitbucketPRCommentReply,
  BitbucketPRCommentThreadResolve,
  BitbucketPRComments,
  BitbucketPRLineComment,
  BitbucketPRList,
  BitbucketPRReviewStatus,
  BitbucketPRTasks,
  BitbucketSetPRTaskState
} from '../../../../../../shared/rpc-contract/bitbucket-params'
import {
  connectBitbucket,
  disconnectBitbucket,
  getBitbucketConnectionStatus
} from '../../../../../bitbucket/credential-connection'
import { _resetPreflightCache } from '../../../../../preflight/agent-detection'
import { assertIntegrationCredentialCaller } from '../../../callers/integration-credential-caller'

const CREDENTIAL_WRITE_REFUSAL =
  'Change Bitbucket credentials in Settings > Integrations or with the CLI on this host.'

// Why on the host: its preflight and Bitbucket client read ~/.orca/bitbucket-credential.* there.
export const BITBUCKET_METHODS = [
  defineMethod({
    name: 'bitbucket.connect',
    permission: 'accounts-admin',
    share: 'not-shared',
    params: BitbucketConnectParams,
    handler: async (params, ctx) => {
      assertIntegrationCredentialCaller(ctx, CREDENTIAL_WRITE_REFUSAL)
      const result = await connectBitbucket(params)
      if (result.ok) {
        // Refresh cached source-control preflight so the card shows connected without a restart.
        _resetPreflightCache()
      }
      return result
    }
  }),
  defineMethod({
    name: 'bitbucket.disconnect',
    permission: 'accounts-admin',
    share: 'not-shared',
    params: null,
    handler: async (_, ctx) => {
      assertIntegrationCredentialCaller(ctx, CREDENTIAL_WRITE_REFUSAL)
      await disconnectBitbucket()
      _resetPreflightCache()
      return { ok: true as const }
    }
  }),
  defineMethod({
    name: 'bitbucket.status',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    // Metadata only: status never decrypts the secret or returns it.
    handler: async () => getBitbucketConnectionStatus()
  }),

  defineMethod({
    name: 'bitbucket.mergePR',
    permission: 'workspace',
    share: 'not-shared',
    params: BitbucketMergePr,
    handler: async (params, { runtime }) =>
      runtime.mergeBitbucketRepoPR(params.repo, params.prNumber)
  }),
  defineMethod({
    name: 'bitbucket.listPRs',
    permission: 'workspace',
    share: 'not-shared',
    params: BitbucketPRList,
    handler: async (params, { runtime }) =>
      runtime.listBitbucketRepoPullRequests(params.repo, params.filter)
  }),
  defineMethod({
    name: 'bitbucket.prComments',
    permission: 'workspace',
    share: 'not-shared',
    params: BitbucketPRComments,
    handler: async (params, { runtime }) =>
      runtime.getBitbucketRepoPRComments(params.repo, params.prNumber)
  }),
  defineMethod({
    name: 'bitbucket.addPRCommentReply',
    permission: 'workspace',
    share: 'not-shared',
    params: BitbucketPRCommentReply,
    handler: async (params, { runtime }) =>
      runtime.replyToBitbucketRepoPRComment(
        params.repo,
        params.prNumber,
        params.parentCommentId,
        params.body
      )
  }),
  defineMethod({
    name: 'bitbucket.addPRLineComment',
    permission: 'workspace',
    share: 'not-shared',
    params: BitbucketPRLineComment,
    handler: async (params, { runtime }) =>
      runtime.addBitbucketRepoPRLineComment(params.repo, params.prNumber, {
        path: params.path,
        line: params.line,
        body: params.body,
        srcPath: params.srcPath,
        lineType: params.lineType,
        fromHash: params.fromHash,
        toHash: params.toHash
      })
  }),
  defineMethod({
    name: 'bitbucket.addPRComment',
    permission: 'workspace',
    share: 'not-shared',
    params: BitbucketPRComment,
    handler: async (params, { runtime }) =>
      runtime.addBitbucketRepoPRComment(params.repo, params.prNumber, params.body)
  }),
  defineMethod({
    name: 'bitbucket.resolvePRCommentThread',
    permission: 'workspace',
    share: 'not-shared',
    params: BitbucketPRCommentThreadResolve,
    handler: async (params, { runtime }) =>
      runtime.resolveBitbucketRepoPRCommentThread(
        params.repo,
        params.prNumber,
        params.threadRootCommentId,
        params.resolved
      )
  }),
  defineMethod({
    name: 'bitbucket.setPRReviewStatus',
    permission: 'workspace',
    share: 'not-shared',
    params: BitbucketPRReviewStatus,
    handler: async (params, { runtime }) =>
      runtime.setBitbucketRepoPRReviewStatus(params.repo, params.prNumber, params.status)
  }),
  defineMethod({
    name: 'bitbucket.prTasks',
    permission: 'workspace',
    share: 'not-shared',
    params: BitbucketPRTasks,
    handler: async (params, { runtime }) =>
      runtime.getBitbucketRepoPRTasks(params.repo, params.prNumber)
  }),
  defineMethod({
    name: 'bitbucket.addPRTask',
    permission: 'workspace',
    share: 'not-shared',
    params: BitbucketAddPRTask,
    handler: async (params, { runtime }) =>
      runtime.addBitbucketRepoPRTask(params.repo, params.prNumber, params.text)
  }),
  defineMethod({
    name: 'bitbucket.setPRTaskState',
    permission: 'workspace',
    share: 'not-shared',
    params: BitbucketSetPRTaskState,
    handler: async (params, { runtime }) =>
      runtime.setBitbucketRepoPRTaskState(params.repo, params.prNumber, params.taskId, params.state)
  })
]
