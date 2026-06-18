import type {
  ChecklistItem,
  Tender,
  TenderFormValues,
  TenderPayload,
  TenderStatus,
} from '../../../types/tender'
import { getTenderWorkflowStatus } from './workflowStatus'
import { toNumber } from '../../../utils/format'

export const createDefaultChecklist = (): ChecklistItem[] => [
  { id: crypto.randomUUID(), title: 'Подготовить заявку', checked: false },
  { id: crypto.randomUUID(), title: 'Проверить документы', checked: false },
  { id: crypto.randomUUID(), title: 'Согласовать стоимость', checked: false },
]

export const createEmptyTenderForm = (): TenderFormValues => ({
  customer: '',
  deadline: '',
  deadlineTime: '',
  submissionMethod: '',
  title: '',
  declaredPrice: '',
  preferredPrice: '',
  ourPrice: '',
  documents: '',
  tenderUrl: '',
  technicalProposal: '',
  reduction: false,
  isReady: false,
  documentsReady: false,
  workflowStatus: 'in_progress',
  description: '',
  implementationDeadline: '',
  checklist: createDefaultChecklist(),
})

export const tenderToFormValues = (tender: Tender): TenderFormValues => ({
  customer: tender.customer,
  deadline: tender.deadline,
  deadlineTime: tender.deadlineTime ?? '',
  submissionMethod: tender.submissionMethod,
  title: tender.title,
  declaredPrice: String(tender.declaredPrice),
  preferredPrice: String(tender.preferredPrice),
  ourPrice: String(tender.ourPrice),
  documents: tender.documents,
  tenderUrl: tender.tenderUrl,
  technicalProposal: tender.technicalProposal,
  reduction: tender.reduction,
  isReady: tender.isReady,
  documentsReady: tender.documentsReady,
  workflowStatus: getTenderWorkflowStatus(tender),
  description: tender.description,
  implementationDeadline: tender.implementationDeadline,
  checklist: tender.checklist,
})

export const formValuesToTenderPayload = (
  values: TenderFormValues,
  status: TenderStatus,
): TenderPayload => ({
  customer: values.customer.trim(),
  deadline: values.deadline,
  deadlineTime: values.deadlineTime,
  submissionMethod: values.submissionMethod.trim(),
  title: values.title.trim(),
  declaredPrice: toNumber(values.declaredPrice),
  preferredPrice: toNumber(values.preferredPrice),
  ourPrice: toNumber(values.ourPrice),
  documents: values.documents.trim(),
  tenderUrl: values.tenderUrl.trim(),
  technicalProposal: values.technicalProposal.trim(),
  reduction: values.reduction,
  isReady: values.isReady,
  documentsReady: values.documentsReady,
  workflowStatus: values.workflowStatus,
  status,
  description: values.description.trim(),
  implementationDeadline: values.implementationDeadline.trim(),
  checklist: values.checklist.filter((item) => item.title.trim()),
})
