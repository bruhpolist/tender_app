import type { QueryResultRow } from 'pg'

export function mapUser(row: QueryResultRow) {
  return {
    id: row.id,
    email: row.email,
    nickname: row.nickname,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}
