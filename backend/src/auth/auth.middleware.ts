import type { NextFunction, Request, Response } from 'express'
import { pool } from '../db'
import { hashSessionToken } from './auth.crypto'
import { mapUser } from './auth.mapper'

declare global {
  namespace Express {
    interface Request {
      user?: ReturnType<typeof mapUser>
      authTokenHash?: string
    }
  }
}

function getBearerToken(req: Request) {
  const header = req.headers.authorization
  if (!header?.startsWith('Bearer ')) return null
  return header.slice('Bearer '.length)
}

export async function optionalAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const token = getBearerToken(req)
    if (!token) {
      next()
      return
    }

    const tokenHash = hashSessionToken(token)
    const result = await pool.query(
      `
        SELECT u.*
        FROM auth_tokens at
        JOIN users u ON u.id = at.user_id
        WHERE at.token_hash = $1 AND at.expires_at > now()
      `,
      [tokenHash],
    )

    if (result.rowCount) {
      req.user = mapUser(result.rows[0])
      req.authTokenHash = tokenHash
    }

    next()
  } catch (error) {
    next(error)
  }
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!req.user) {
    res.status(401).json({ message: 'Unauthorized' })
    return
  }

  next()
}
