import type { Tender, TenderWorkflowStatus } from '../../../types/tender'

export type WorkflowStatusMeta = {
  label: string
  className: string
}

export const workflowStatusMeta: Record<TenderWorkflowStatus, WorkflowStatusMeta> = {
  in_progress: {
    label: 'В работе',
    className: 'workflow-badge--in-progress',
  },
  ready_to_submit: {
    label: 'Готов к подаче',
    className: 'workflow-badge--ready',
  },
  awaiting_result: {
    label: 'Ожидание результата',
    className: 'workflow-badge--awaiting',
  },
  passed: {
    label: 'Выиграли',
    className: 'workflow-badge--passed',
  },
  not_passed: {
    label: 'Проиграли',
    className: 'workflow-badge--not-passed',
  },
  not_held: {
    label: 'Не состоялся',
    className: 'workflow-badge--not-held',
  },
  cancelled: {
    label: 'Отменен',
    className: 'workflow-badge--cancelled',
  },
}

export function isTenderWorkflowStatus(value: unknown): value is TenderWorkflowStatus {
  return typeof value === 'string' && value in workflowStatusMeta
}

export function getTenderWorkflowStatus(
  tender: Pick<Tender, 'documentsReady' | 'isReady'> & {
    workflowStatus?: TenderWorkflowStatus | string | null
  },
): TenderWorkflowStatus {
  if (isTenderWorkflowStatus(tender.workflowStatus)) return tender.workflowStatus
  if (tender.isReady) return 'awaiting_result'
  if (tender.documentsReady) return 'ready_to_submit'
  return 'in_progress'
}

export function getWorkflowPatch(workflowStatus: TenderWorkflowStatus) {
  if (workflowStatus === 'in_progress') {
    return { workflowStatus, documentsReady: false, isReady: false }
  }

  if (workflowStatus === 'ready_to_submit') {
    return { workflowStatus, documentsReady: true, isReady: false }
  }

  return { workflowStatus, documentsReady: true, isReady: true }
}
