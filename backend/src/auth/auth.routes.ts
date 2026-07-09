import { Router } from 'express'
import { pool } from '../db'
import { createSessionToken, hashPassword, hashSessionToken, verifyPassword } from './auth.crypto'
import { mapUser } from './auth.mapper'
import { optionalAuth, requireAuth } from './auth.middleware'
import { loginSchema, passwordSchema, profileSchema, registerSchema } from './auth.schema'

export const authRouter = Router()

function normalizeEmail(email: string) {
  return email.trim().toLowerCase()
}

async function createToken(userId: string) {
  const token = createSessionToken()
  const tokenHash = hashSessionToken(token)

  await pool.query(
    `
      INSERT INTO auth_tokens (user_id, token_hash, expires_at)
      VALUES ($1, $2, now() + INTERVAL '30 days')
    `,
    [userId, tokenHash],
  )

  return token
}

authRouter.post('/register', async (req, res, next) => {
  try {
    const payload = registerSchema.parse(req.body)
    const email = normalizeEmail(payload.email)
    const passwordHash = await hashPassword(payload.password)
    const result = await pool.query(
      `
        INSERT INTO users (email, nickname, password_hash)
        VALUES ($1, $2, $3)
        RETURNING *
      `,
      [email, email, passwordHash],
    )
    const user = mapUser(result.rows[0])
    const token = await createToken(user.id)
    res.status(201).json({ user, token })
  } catch (error) {
    if (isUniqueViolation(error)) {
      res.status(409).json({ message: 'User already exists' })
      return
    }
    next(error)
  }
})

authRouter.post('/login', async (req, res, next) => {
  try {
    const payload = loginSchema.parse(req.body)
    const email = normalizeEmail(payload.email)
    const result = await pool.query(
      'SELECT * FROM users WHERE lower(email) = lower($1) LIMIT 1',
      [email],
    )

    if (!result.rowCount) {
      res.status(401).json({ message: 'Invalid credentials' })
      return
    }

    const userRow = result.rows[0]
    const isValid = await verifyPassword(payload.password, userRow.password_hash)

    if (!isValid) {
      res.status(401).json({ message: 'Invalid credentials' })
      return
    }

    const user = mapUser(userRow)
    const token = await createToken(user.id)
    res.json({ user, token })
  } catch (error) {
    next(error)
  }
})

authRouter.get('/me', optionalAuth, requireAuth, (req, res) => {
  res.json(req.user)
})

authRouter.get('/users', optionalAuth, requireAuth, async (_req, res, next) => {
  try {
    const result = await pool.query(
      'SELECT id, email, nickname, created_at, updated_at FROM users ORDER BY nickname ASC, email ASC',
    )
    res.json(result.rows.map(mapUser))
  } catch (error) {
    next(error)
  }
})

authRouter.patch('/me', optionalAuth, requireAuth, async (req, res, next) => {
  try {
    const payload = profileSchema.parse(req.body)
    const result = await pool.query(
      `
        UPDATE users
        SET nickname = $1, updated_at = now()
        WHERE id = $2
        RETURNING *
      `,
      [payload.nickname, req.user!.id],
    )
    res.json(mapUser(result.rows[0]))
  } catch (error) {
    next(error)
  }
})

authRouter.patch('/password', optionalAuth, requireAuth, async (req, res, next) => {
  try {
    const payload = passwordSchema.parse(req.body)
    const passwordHash = await hashPassword(payload.password)
    await pool.query(
      `
        UPDATE users
        SET password_hash = $1, updated_at = now()
        WHERE id = $2
      `,
      [passwordHash, req.user!.id],
    )
    res.status(204).send()
  } catch (error) {
    next(error)
  }
})

authRouter.post('/logout', optionalAuth, requireAuth, async (req, res, next) => {
  try {
    await pool.query('DELETE FROM auth_tokens WHERE token_hash = $1', [req.authTokenHash])
    res.status(204).send()
  } catch (error) {
    next(error)
  }
})

function isUniqueViolation(error: unknown) {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === '23505'
}
