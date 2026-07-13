export type TenderStatus = 'active' | 'archived'
export type TenderSource = '' | 'icetrade' | 'goszakupki'

export type TenderWorkflowStatus =
  | 'in_progress'
  | 'ready_to_submit'
  | 'awaiting_result'
  | 'passed'
  | 'not_passed'
  | 'not_held'
  | 'cancelled'

export type ChecklistItem = {
  id: string
  title: string
  checked: boolean
}

export type ProvidedDocument = {
  name: string
  href: string
}

export type Tender = {
  id: string
  customer: string
  deadline: string
  deadlineTime: string
  submissionMethod: string
  title: string
  declaredPrice: number
  preferredPrice: number
  ourPrice: number
  documents: string
  tenderUrl: string
  tenderSource: TenderSource
  technicalProposal: string
  reduction: boolean
  isReady: boolean
  documentsReady: boolean
  workflowStatus: TenderWorkflowStatus
  outcomeReason: string
  outcomeCompetitor: string
  assigneeUserId: string | null
  assignee: Pick<AuthUser, 'id' | 'email' | 'nickname'> | null
  status: TenderStatus
  description: string
  implementationDeadline: string
  providedDocuments: ProvidedDocument[]
  checklist: ChecklistItem[]
  position: number
  isBookmarked: boolean
  createdAt: string
  updatedAt: string
}

export type TenderFormValues = {
  customer: string
  deadline: string
  deadlineTime: string
  submissionMethod: string
  title: string
  declaredPrice: string
  preferredPrice: string
  ourPrice: string
  documents: string
  tenderUrl: string
  tenderSource: TenderSource
  technicalProposal: string
  reduction: boolean
  isReady: boolean
  documentsReady: boolean
  workflowStatus: TenderWorkflowStatus
  outcomeReason: string
  outcomeCompetitor: string
  assigneeUserId: string | null
  description: string
  implementationDeadline: string
  providedDocuments: ProvidedDocument[]
  checklist: ChecklistItem[]
}

export type TenderPayload = Omit<
  Tender,
  'id' | 'createdAt' | 'updatedAt' | 'position' | 'isBookmarked' | 'assignee'
> & {
  position?: number
}

export type AuthUser = {
  id: string
  email: string
  nickname: string
  createdAt: string
  updatedAt: string
}

export type AuthResponse = {
  user: AuthUser
  token: string
}

export type TenderComment = {
  id: string
  tenderId: string
  body: string
  author: Pick<AuthUser, 'id' | 'email' | 'nickname'>
  createdAt: string
  updatedAt: string
}

export type TenderAttachment = {
  id: string
  tenderId: string
  fileName: string
  mimeType: string
  size: number
  createdAt: string
}

export type TenderAnalysis = {
  text: string
  generatedAt: string | null
}
