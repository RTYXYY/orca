import { z } from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { requiredString } from './rpc-param-primitives'

export const BitbucketMergePr = lazyZodSchema(() =>
  z.object({
    repo: requiredString('Missing repo selector'),
    prNumber: z.number().int().positive()
  })
)

export const BitbucketPRList = lazyZodSchema(() =>
  z.object({
    repo: requiredString('Missing repo selector'),
    filter: z.enum(['open', 'mine', 'needs-review'])
  })
)

export const BitbucketPRComments = lazyZodSchema(() =>
  z.object({
    repo: requiredString('Missing repo selector'),
    prNumber: z.number().int().positive()
  })
)

export const BitbucketPRComment = lazyZodSchema(() =>
  z.object({
    repo: requiredString('Missing repo selector'),
    prNumber: z.number().int().positive(),
    body: requiredString('Missing comment body')
  })
)

export const BitbucketPRCommentReply = lazyZodSchema(() =>
  z.object({
    repo: requiredString('Missing repo selector'),
    prNumber: z.number().int().positive(),
    parentCommentId: z.number().int().positive(),
    body: requiredString('Missing comment body')
  })
)

export const BitbucketPRCommentThreadResolve = lazyZodSchema(() =>
  z.object({
    repo: requiredString('Missing repo selector'),
    prNumber: z.number().int().positive(),
    threadRootCommentId: z.number().int().positive(),
    resolved: z.boolean()
  })
)

export const BitbucketPRLineComment = lazyZodSchema(() =>
  z.object({
    repo: requiredString('Missing repo selector'),
    prNumber: z.number().int().positive(),
    path: requiredString('Missing file path'),
    line: z.number().int().positive(),
    body: requiredString('Missing comment body'),
    srcPath: z.string().optional(),
    lineType: z.enum(['ADDED', 'CONTEXT', 'REMOVED']).optional(),
    fromHash: z.string().optional(),
    toHash: z.string().optional()
  })
)

export const BitbucketPRReviewStatus = lazyZodSchema(() =>
  z.object({
    repo: requiredString('Missing repo selector'),
    prNumber: z.number().int().positive(),
    status: z.enum(['APPROVED', 'NEEDS_WORK', 'UNAPPROVED'])
  })
)

export const BitbucketPRTasks = lazyZodSchema(() =>
  z.object({
    repo: requiredString('Missing repo selector'),
    prNumber: z.number().int().positive()
  })
)

export const BitbucketAddPRTask = lazyZodSchema(() =>
  z.object({
    repo: requiredString('Missing repo selector'),
    prNumber: z.number().int().positive(),
    text: requiredString('Missing task text')
  })
)

export const BitbucketSetPRTaskState = lazyZodSchema(() =>
  z.object({
    repo: requiredString('Missing repo selector'),
    prNumber: z.number().int().positive(),
    taskId: z.number().int().positive(),
    state: z.enum(['OPEN', 'RESOLVED'])
  })
)
