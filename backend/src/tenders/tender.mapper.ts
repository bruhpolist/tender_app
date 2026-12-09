import type { QueryResultRow } from 'pg'

function mapDateOnly(value: unknown) {
  if (value == null) return ''
  if (value instanceof Date) {
    const year = value.getFullYear()
    const month = String(value.getMonth() + 1).padStart(2, '0')
    const day = String(value.getDate()).padStart(2, '0')
    return `${year}-${month}-${day}`
  }

  return String(value).slice(0, 10)
}

export function mapTender(row: QueryResultRow) {
  return {
    id: row.id,
    customer: row.customer,
    deadline: mapDateOnly(row.deadline),
    deadlineTime: row.deadline_time ?? '',
    submissionMethod: row.submission_method ?? '',
    title: row.title,
    declaredPrice: Number(row.declared_price),
    preferredPrice: Number(row.preferred_price ?? 0),
    ourPrice: Number(row.our_price),
    documents: row.documents,
    tenderUrl: row.tender_url ?? '',
    tenderSource: row.tender_source ?? '',
    technicalProposal: row.technical_proposal ?? '',
    reduction: row.reduction,
    isReady: Boolean(row.is_ready),
    documentsReady: Boolean(row.documents_ready),
    workflowStatus: normalizeWorkflowStatus(row.workflow_status, row),
    outcomeReason: row.outcome_reason ?? '',
    outcomeCompetitor: row.outcome_competitor ?? '',
    assigneeUserId: row.assignee_user_id ?? null,
    assignee: row.assignee_user_id
      ? {
          id: row.assignee_user_id,
          email: row.assignee_email,
          nickname: row.assignee_nickname,
        }
      : null,
    status: row.status,
    description: row.description,
    implementationDeadline: row.implementation_deadline ?? '',
    providedDocuments: normalizeArray(row.provided_documents),
    checklist: normalizeArray(row.checklist),
    position: row.position,
    isBookmarked: Boolean(row.is_bookmarked),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function normalizeArray(value: unknown) {
  return Array.isArray(value) ? value : []
}

function normalizeWorkflowStatus(value: unknown, row: QueryResultRow) {
  if (
    value === 'in_progress' ||
    value === 'ready_to_submit' ||
    value === 'awaiting_result' ||
    value === 'passed' ||
    value === 'not_passed' ||
    value === 'not_held' ||
    value === 'cancelled'
  ) {
    return value
  }

  return deriveWorkflowStatus(row)
}

function deriveWorkflowStatus(row: QueryResultRow) {
  if (row.is_ready) return 'awaiting_result'
  if (row.documents_ready) return 'ready_to_submit'
  return 'in_progress'
}

export function mapComment(row: QueryResultRow) {
  return {
    id: row.id,
    tenderId: row.tender_id,
    body: row.body,
    author: {
      id: row.user_id,
      email: row.email,
      nickname: row.nickname,
    },
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export function mapAttachment(row: QueryResultRow) {
  return {
    id: row.id,
    tenderId: row.tender_id,
    fileName: row.file_name,
    mimeType: row.mime_type,
    size: Number(row.file_size),
    createdAt: row.created_at,
  }
}
