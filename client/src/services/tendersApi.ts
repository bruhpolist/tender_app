import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react'
import type {
  AuthResponse,
  AuthUser,
  ChecklistItem,
  Tender,
  TenderAnalysis,
  TenderAttachment,
  TenderComment,
  TenderPayload,
  TenderStatus,
} from '../types/tender'
import { getAuthToken } from './authToken'
import { apiBase } from './apiConfig'

type ReorderPayload = {
  status: TenderStatus
  ids: string[]
}

type Credentials = {
  email: string
  password: string
}

type TechnicalProposalMode = 'base' | 'keyPoints'
type TenderImportSource = 'icetrade' | 'goszakupki'

export const tendersApi = createApi({
  reducerPath: 'tendersApi',
  baseQuery: fetchBaseQuery({
    baseUrl: `${apiBase}/api`,
    prepareHeaders: (headers) => {
      const token = getAuthToken()
      if (token) {
        headers.set('authorization', `Bearer ${token}`)
      }
      return headers
    },
  }),
  tagTypes: ['Tender', 'User', 'Comment', 'Bookmark', 'Attachment', 'Analysis'],
  endpoints: (builder) => ({
    register: builder.mutation<AuthResponse, Credentials>({
      query: (body) => ({
        url: '/auth/register',
        method: 'POST',
        body,
      }),
      invalidatesTags: ['User', 'Tender', 'Bookmark'],
    }),
    login: builder.mutation<AuthResponse, Credentials>({
      query: (body) => ({
        url: '/auth/login',
        method: 'POST',
        body,
      }),
      invalidatesTags: ['User', 'Tender', 'Bookmark'],
    }),
    getMe: builder.query<AuthUser, void>({
      query: () => '/auth/me',
      providesTags: ['User'],
    }),
    getUsers: builder.query<AuthUser[], void>({
      query: () => '/auth/users',
      providesTags: ['User'],
    }),
    updateProfile: builder.mutation<AuthUser, { nickname: string }>({
      query: (body) => ({
        url: '/auth/me',
        method: 'PATCH',
        body,
      }),
      invalidatesTags: ['User', 'Comment'],
    }),
    updatePassword: builder.mutation<void, { password: string }>({
      query: (body) => ({
        url: '/auth/password',
        method: 'PATCH',
        body,
      }),
    }),
    logout: builder.mutation<void, void>({
      query: () => ({
        url: '/auth/logout',
        method: 'POST',
      }),
      invalidatesTags: ['User', 'Tender', 'Bookmark'],
    }),
    getTenders: builder.query<Tender[], void>({
      query: () => '/tenders',
      providesTags: (result) =>
        result
          ? [
              ...result.map(({ id }) => ({ type: 'Tender' as const, id })),
              { type: 'Tender', id: 'LIST' },
            ]
          : [{ type: 'Tender', id: 'LIST' }],
    }),
    getTenderAnalysis: builder.query<TenderAnalysis, void>({
      query: () => '/tenders/analysis',
      providesTags: ['Analysis'],
    }),
    getAssignedTenders: builder.query<Tender[], void>({
      query: () => '/tenders/assigned/me',
      providesTags: (result) =>
        result
          ? [
              ...result.map(({ id }) => ({ type: 'Tender' as const, id })),
              { type: 'Tender', id: 'ASSIGNED' },
            ]
          : [{ type: 'Tender', id: 'ASSIGNED' }],
    }),
    refreshTenderAnalysis: builder.mutation<TenderAnalysis, void>({
      query: () => ({
        url: '/tenders/analysis/refresh',
        method: 'POST',
      }),
      invalidatesTags: ['Analysis'],
    }),
    createTender: builder.mutation<Tender, TenderPayload>({
      query: (body) => ({
        url: '/tenders',
        method: 'POST',
        body,
      }),
      invalidatesTags: ['Bookmark', { type: 'Tender', id: 'LIST' }],
    }),
    importTender: builder.mutation<Tender, { source: TenderImportSource; url: string; html?: string }>({
      query: (body) => ({
        url: '/tenders/import',
        method: 'POST',
        body,
      }),
      invalidatesTags: ['Bookmark', { type: 'Tender', id: 'LIST' }],
    }),
    importCatalogTender: builder.mutation<{ boardTenderId: string; created: boolean }, string>({
      query: (id) => ({ url: `/catalog/${id}/board`, method: 'POST' }),
      invalidatesTags: (_result, error) => error ? [] : [{ type: 'Tender', id: 'LIST' }],
    }),
    updateTender: builder.mutation<Tender, { id: string; patch: Partial<TenderPayload> }>({
      query: ({ id, patch }) => ({
        url: `/tenders/${id}`,
        method: 'PATCH',
        body: patch,
      }),
      invalidatesTags: (_result, _error, { id }) => [
        { type: 'Tender', id },
        { type: 'Tender', id: 'LIST' },
        { type: 'Tender', id: 'ASSIGNED' },
        'Bookmark',
      ],
    }),
    archiveTender: builder.mutation<Tender, string>({
      query: (id) => ({
        url: `/tenders/${id}/archive`,
        method: 'POST',
      }),
      invalidatesTags: ['Bookmark', { type: 'Tender', id: 'LIST' }, { type: 'Tender', id: 'ASSIGNED' }],
    }),
    restoreTender: builder.mutation<Tender, string>({
      query: (id) => ({
        url: `/tenders/${id}/restore`,
        method: 'POST',
      }),
      invalidatesTags: [{ type: 'Tender', id: 'LIST' }, { type: 'Tender', id: 'ASSIGNED' }],
    }),
    deleteTender: builder.mutation<void, string>({
      query: (id) => ({
        url: `/tenders/${id}`,
        method: 'DELETE',
      }),
      invalidatesTags: (_result, _error, id) => [
        'Bookmark',
        { type: 'Tender', id },
        { type: 'Tender', id: 'LIST' },
        { type: 'Tender', id: 'ASSIGNED' },
      ],
    }),
    updateChecklist: builder.mutation<
      Tender,
      { id: string; checklist: ChecklistItem[] }
    >({
      query: ({ id, checklist }) => ({
        url: `/tenders/${id}/checklist`,
        method: 'PATCH',
        body: { checklist },
      }),
      invalidatesTags: (_result, _error, { id }) => [
        { type: 'Tender', id },
        { type: 'Tender', id: 'LIST' },
      ],
    }),
    reorderTenders: builder.mutation<Tender[], ReorderPayload>({
      query: (body) => ({
        url: '/tenders/reorder',
        method: 'PATCH',
        body,
      }),
      async onQueryStarted({ status, ids }, { dispatch, queryFulfilled }) {
        const patch = dispatch(
          tendersApi.util.updateQueryData('getTenders', undefined, (draft) => {
            const positionById = new Map(ids.map((id, index) => [id, index + 1]))

            draft.forEach((tender) => {
              const nextPosition = positionById.get(tender.id)
              if (tender.status === status && nextPosition) {
                tender.position = nextPosition
              }
            })
          }),
        )

        try {
          await queryFulfilled
        } catch {
          patch.undo()
        }
      },
      invalidatesTags: [{ type: 'Tender', id: 'LIST' }],
    }),
    getBookmarks: builder.query<Tender[], void>({
      query: () => '/tenders/bookmarks',
      providesTags: ['Bookmark'],
    }),
    addBookmark: builder.mutation<void, string>({
      query: (id) => ({
        url: `/tenders/${id}/bookmark`,
        method: 'PUT',
      }),
      invalidatesTags: ['Bookmark', { type: 'Tender', id: 'LIST' }],
    }),
    removeBookmark: builder.mutation<void, string>({
      query: (id) => ({
        url: `/tenders/${id}/bookmark`,
        method: 'DELETE',
      }),
      invalidatesTags: ['Bookmark', { type: 'Tender', id: 'LIST' }],
    }),
    getComments: builder.query<TenderComment[], string>({
      query: (tenderId) => `/tenders/${tenderId}/comments`,
      providesTags: (_result, _error, tenderId) => [{ type: 'Comment', id: tenderId }],
    }),
    createComment: builder.mutation<TenderComment, { tenderId: string; body: string }>({
      query: ({ tenderId, body }) => ({
        url: `/tenders/${tenderId}/comments`,
        method: 'POST',
        body: { body },
      }),
      invalidatesTags: (_result, _error, { tenderId }) => [
        { type: 'Comment', id: tenderId },
      ],
    }),
    updateComment: builder.mutation<
      TenderComment,
      { tenderId: string; commentId: string; body: string }
    >({
      query: ({ tenderId, commentId, body }) => ({
        url: `/tenders/${tenderId}/comments/${commentId}`,
        method: 'PATCH',
        body: { body },
      }),
      invalidatesTags: (_result, _error, { tenderId }) => [
        { type: 'Comment', id: tenderId },
      ],
    }),
    getAttachments: builder.query<TenderAttachment[], string>({
      query: (tenderId) => `/tenders/${tenderId}/attachments`,
      providesTags: (_result, _error, tenderId) => [{ type: 'Attachment', id: tenderId }],
    }),
    uploadAttachment: builder.mutation<
      TenderAttachment,
      {
        tenderId: string
        fileName: string
        mimeType: string
        size: number
        dataBase64: string
      }
    >({
      query: ({ tenderId, ...body }) => ({
        url: `/tenders/${tenderId}/attachments`,
        method: 'POST',
        body,
      }),
      invalidatesTags: (_result, _error, { tenderId }) => [
        { type: 'Attachment', id: tenderId },
      ],
    }),
    deleteAttachment: builder.mutation<void, { tenderId: string; attachmentId: string }>({
      query: ({ tenderId, attachmentId }) => ({
        url: `/tenders/${tenderId}/attachments/${attachmentId}`,
        method: 'DELETE',
      }),
      invalidatesTags: (_result, _error, { tenderId }) => [
        { type: 'Attachment', id: tenderId },
      ],
    }),
    generateTechnicalProposal: builder.mutation<
      { text: string },
      { tenderId: string; mode: TechnicalProposalMode }
    >({
      query: ({ tenderId, mode }) => ({
        url: `/tenders/${tenderId}/technical-proposal/generate`,
        method: 'POST',
        body: { mode },
      }),
    }),
  }),
})

export const {
  useAddBookmarkMutation,
  useArchiveTenderMutation,
  useCreateCommentMutation,
  useCreateTenderMutation,
  useDeleteAttachmentMutation,
  useDeleteTenderMutation,
  useGetAttachmentsQuery,
  useGetBookmarksQuery,
  useGetCommentsQuery,
  useGetMeQuery,
  useGetUsersQuery,
  useGetAssignedTendersQuery,
  useGetTenderAnalysisQuery,
  useGetTendersQuery,
  useGenerateTechnicalProposalMutation,
  useImportTenderMutation,
  useImportCatalogTenderMutation,
  useLoginMutation,
  useLogoutMutation,
  useRegisterMutation,
  useRemoveBookmarkMutation,
  useRefreshTenderAnalysisMutation,
  useRestoreTenderMutation,
  useReorderTendersMutation,
  useUploadAttachmentMutation,
  useUpdateChecklistMutation,
  useUpdateCommentMutation,
  useUpdatePasswordMutation,
  useUpdateProfileMutation,
  useUpdateTenderMutation,
} = tendersApi
