export type TenderStatus = 'active' | 'archived'

export type ChecklistItem = {
  id: string
  title: string
  checked: boolean
}

export type Tender = {
  id: string
  customer: string
  deadline: string
  submissionMethod: string
  title: string
  declaredPrice: number
  preferredPrice: number
  ourPrice: number
  documents: string
  tenderUrl: string
  technicalProposal: string
  reduction: boolean
  isReady: boolean
  documentsReady: boolean
  status: TenderStatus
  description: string
  implementationDeadline: string
  checklist: ChecklistItem[]
  position: number
  isBookmarked: boolean
  createdAt: string
  updatedAt: string
}

export type TenderFormValues = {
  customer: string
  deadline: string
  submissionMethod: string
  title: string
  declaredPrice: string
  preferredPrice: string
  ourPrice: string
  documents: string
  tenderUrl: string
  technicalProposal: string
  reduction: boolean
  isReady: boolean
  documentsReady: boolean
  description: string
  implementationDeadline: string
  checklist: ChecklistItem[]
}

export type TenderPayload = Omit<
  Tender,
  'id' | 'createdAt' | 'updatedAt' | 'position' | 'isBookmarked'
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
