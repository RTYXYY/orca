import type { ExecutionHostId } from '../../shared/execution-host/execution-host'
import type { HostedReviewProvider } from '../../shared/source-control/hosted-review/hosted-review-contracts'
import type { HostedReviewCreationProvider } from '../../shared/source-control/hosted-review/hosted-review-creation-providers'
import { getEnterpriseGitHubRepoSlug } from '../github/repositories/github-enterprise-repository'
import { acquire, release } from '../github/execution/github-operation-slots'
import { extractExecError } from '../git/command-runner/process-capture/exec-error'
import { ghExecFileAsync } from '../git/command-runner/hosted-cli/gh-exec-file'
import { glabExecFileAsync } from '../git/command-runner/hosted-cli/glab-exec-file'
import { hostedReviewSshConnectionId } from './hosted-review-execution-host'
import {
  getHostedReviewLocalGitOptions,
  type HostedReviewExecutionOptions
} from './hosted-review-git-options'

async function isGitHubAuthenticated(
  repoPath: string,
  connectionId: string | null,
  options: HostedReviewExecutionOptions = {}
): Promise<boolean> {
  // Enterprise resolution already proved host authentication; avoid a redundant probe (#8312).
  if (await getEnterpriseGitHubRepoSlug(repoPath, connectionId, options)) {
    return true
  }
  await acquire()
  try {
    // Scope rate-limit breaker to the probed github.com host, independent of GH_HOST.
    const execOptions = connectionId
      ? { host: 'github.com' }
      : { cwd: repoPath, ...getHostedReviewLocalGitOptions(options), host: 'github.com' }
    try {
      await ghExecFileAsync(['auth', 'status', '--hostname', 'github.com', '--active'], execOptions)
      return true
    } catch (error) {
      const { stderr } = extractExecError(error)
      if (/unknown flag:\s*--active/i.test(stderr)) {
        await ghExecFileAsync(['auth', 'status', '--hostname', 'github.com'], execOptions)
        return true
      }
      return false
    }
  } catch {
    return false
  } finally {
    release()
  }
}

async function isGitLabAuthenticated(
  repoPath: string,
  connectionId: string | null,
  options: HostedReviewExecutionOptions = {}
): Promise<boolean> {
  const [
    { getProjectSlug },
    { acquire: acquireGlab, release: releaseGlab },
    { glabRepoExecOptions }
  ] = await Promise.all([
    import('../gitlab/projects/gitlab-project-slug'),
    import('../gitlab/requests/glab-request-admission'),
    import('../gitlab/projects/gitlab-project-ref-resolution')
  ])
  const projectRef = await getProjectSlug(repoPath, connectionId, options)
  if (!projectRef) {
    return false
  }
  await acquireGlab()
  try {
    await glabExecFileAsync(['auth', 'status', '--hostname', projectRef.host], {
      ...glabRepoExecOptions(repoPath, connectionId),
      ...(connectionId ? {} : getHostedReviewLocalGitOptions(options))
    })
    return true
  } catch {
    return false
  } finally {
    releaseGlab()
  }
}

export function reviewCopy(provider: HostedReviewProvider): {
  shortLabel: 'PR' | 'MR'
  reviewLabel: 'pull request' | 'merge request'
  providerName: string
  authInstruction: string
} {
  if (provider === 'gitlab') {
    return {
      shortLabel: 'MR',
      reviewLabel: 'merge request',
      providerName: 'GitLab',
      authInstruction: 'Run glab auth login'
    }
  }
  if (provider === 'azure-devops') {
    return {
      shortLabel: 'PR',
      reviewLabel: 'pull request',
      providerName: 'Azure DevOps',
      authInstruction: 'Set ORCA_AZURE_DEVOPS_TOKEN'
    }
  }
  if (provider === 'gitea') {
    return {
      shortLabel: 'PR',
      reviewLabel: 'pull request',
      providerName: 'Gitea',
      authInstruction: 'Set ORCA_GITEA_TOKEN and Gitea server URL in Settings > Integrations'
    }
  }
  if (provider === 'bitbucket') {
    return {
      shortLabel: 'PR',
      reviewLabel: 'pull request',
      providerName: 'Bitbucket',
      authInstruction: 'Connect Bitbucket in Settings > Integrations'
    }
  }
  return {
    shortLabel: 'PR',
    reviewLabel: 'pull request',
    providerName: 'GitHub',
    authInstruction: 'Run gh auth login'
  }
}

export async function isProviderAuthenticated(
  provider: HostedReviewCreationProvider,
  repoPath: string,
  executionHostId: ExecutionHostId,
  options: HostedReviewExecutionOptions = {}
): Promise<boolean> {
  if (provider === 'azure-devops') {
    return (
      await import('../azure-devops/pull-request-creation')
    ).isAzureDevOpsReviewCreationAuthenticated()
  }
  if (provider === 'gitea') {
    return (await import('../gitea/pull-request-creation')).isGiteaReviewCreationAuthenticated()
  }
  if (provider === 'bitbucket') {
    // Why: falling through to the GitHub check made Create PR unusable for
    // anyone with Bitbucket connected but no `gh auth login`.
    const serverRepo = await (
      await import('../bitbucket/server-repository-ref')
    ).getBitbucketServerRepoRef(
      repoPath,
      hostedReviewSshConnectionId(executionHostId),
      getHostedReviewLocalGitOptions(options)
    )
    return serverRepo
      ? (await import('../bitbucket/server-pull-request-creation'))
          .isBitbucketServerReviewCreationAuthenticated()
      : (await import('../bitbucket/pull-request-creation'))
          .isBitbucketReviewCreationAuthenticated()
  }
  // Only the CLI-backed probes read a host: `gh` and `glab` run here, and the SSH target only
  // routes the git reads under them. Of the token-backed forges only Bitbucket reads the remote,
  // to tell a Server repo from a Cloud one.
  const connectionId = hostedReviewSshConnectionId(executionHostId)
  if (provider === 'gitlab') {
    return isGitLabAuthenticated(repoPath, connectionId, options)
  }
  return isGitHubAuthenticated(repoPath, connectionId, options)
}
