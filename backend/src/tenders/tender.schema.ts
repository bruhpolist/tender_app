import { z } from 'zod'

export const checklistItemSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  checked: z.boolean(),
})

export const providedDocumentSchema = z.object({
  name: z.string().trim().min(1),
  href: z.string().trim().min(1),
})

export const tenderStatusSchema = z.enum(['active', 'archived'])
export const tenderSourceSchema = z.enum(['', 'icetrade', 'goszakupki'])
export const tenderWorkflowStatusSchema = z.enum([
  'in_progress',
  'ready_to_submit',
  'awaiting_result',
  'passed',
  'not_passed',
  'not_held',
  'cancelled',
])

export const tenderPayloadSchema = z.object({
  customer: z.string().min(1),
  deadline: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  deadlineTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).or(z.literal('')).default(''),
  submissionMethod: z.string().trim().default(''),
  title: z.string().min(1),
  declaredPrice: z.number().nonnegative(),
  preferredPrice: z.number().nonnegative().default(0),
  ourPrice: z.number().nonnegative(),
  documents: z.string().default(''),
  tenderUrl: z.string().trim().default(''),
  tenderSource: tenderSourceSchema.default(''),
  technicalProposal: z.string().default(''),
  reduction: z.boolean(),
  isReady: z.boolean().default(false),
  documentsReady: z.boolean().default(false),
  workflowStatus: tenderWorkflowStatusSchema.default('in_progress'),
  outcomeReason: z.string().trim().default(''),
  outcomeCompetitor: z.string().trim().default(''),
  assigneeUserId: z.string().uuid().nullable().default(null),
  status: tenderStatusSchema.default('active'),
  description: z.string().default(''),
  implementationDeadline: z.string().trim().default(''),
  providedDocuments: z.array(providedDocumentSchema).default([]),
  checklist: z.array(checklistItemSchema).default([]),
  position: z.number().int().optional(),
})

export const tenderPatchSchema = z.object({
  customer: z.string().min(1).optional(),
  deadline: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).or(z.literal('')).optional(),
  deadlineTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).or(z.literal('')).optional(),
  submissionMethod: z.string().trim().optional(),
  title: z.string().min(1).optional(),
  declaredPrice: z.number().nonnegative().optional(),
  preferredPrice: z.number().nonnegative().optional(),
  ourPrice: z.number().nonnegative().optional(),
  documents: z.string().optional(),
  tenderUrl: z.string().trim().optional(),
  tenderSource: tenderSourceSchema.optional(),
  technicalProposal: z.string().optional(),
  reduction: z.boolean().optional(),
  isReady: z.boolean().optional(),
  documentsReady: z.boolean().optional(),
  workflowStatus: tenderWorkflowStatusSchema.optional(),
  outcomeReason: z.string().trim().optional(),
  outcomeCompetitor: z.string().trim().optional(),
  assigneeUserId: z.string().uuid().nullable().optional(),
  status: tenderStatusSchema.optional(),
  description: z.string().optional(),
  implementationDeadline: z.string().trim().optional(),
  providedDocuments: z.array(providedDocumentSchema).optional(),
  checklist: z.array(checklistItemSchema).optional(),
  position: z.number().int().optional(),
})

export const reorderSchema = z.object({
  status: tenderStatusSchema,
  ids: z.array(z.string().uuid()),
})

export const checklistSchema = z.object({
  checklist: z.array(checklistItemSchema),
})

export const commentSchema = z.object({
  body: z.string().trim().min(1).max(2000),
})

export const attachmentUploadSchema = z.object({
  fileName: z.string().trim().min(1).max(255),
  mimeType: z.string().trim().default('application/octet-stream'),
  size: z.number().int().positive().max(20 * 1024 * 1024),
  dataBase64: z.string().min(1),
})

export const technicalProposalGenerationSchema = z.object({
  mode: z.enum(['base', 'keyPoints']),
})

export const tenderImportSchema = z.object({
  source: z.enum(['icetrade', 'goszakupki']),
  url: z.string().trim().url().or(z.literal('')).default(''),
  html: z.string().trim().optional(),
}).refine((payload) => payload.url || payload.html, {
  message: 'URL or HTML is required',
  path: ['url'],
})
