import { Router } from 'express'
import { z } from 'zod'
import { optionalAuth, requireAuth } from '../auth/auth.middleware'
import { pool } from '../db'
import { mapAttachment, mapComment, mapTender } from './tender.mapper'
import {
  attachmentUploadSchema,
  checklistSchema,
  commentSchema,
  reorderSchema,
  technicalProposalGenerationSchema,
  tenderPatchSchema,
  tenderPayloadSchema,
} from './tender.schema'
import {
  createTechnicalProposalTextStream,
  generateTechnicalProposal,
} from './technical-proposal.service'

export const tenderRouter = Router()

const idSchema = z.object({ id: z.string().uuid() })

tenderRouter.get('/', optionalAuth, async (req, res, next) => {
  try {
    const result = await pool.query(`
      SELECT
        t.*,
        CASE
          WHEN $1::uuid IS NULL THEN false
          ELSE tb.user_id IS NOT NULL
        END AS is_bookmarked
      FROM tenders t
      LEFT JOIN tender_bookmarks tb
        ON tb.tender_id = t.id AND tb.user_id = $1::uuid
      ORDER BY t.status ASC, t.position ASC, t.created_at DESC;
    `, [req.user?.id ?? null])
    res.json(result.rows.map(mapTender))
  } catch (error) {
    next(error)
  }
})

tenderRouter.post('/', async (req, res, next) => {
  try {
    const payload = tenderPayloadSchema.parse(req.body)
    const position = payload.position ?? (await getNextPosition(payload.status))
    const result = await pool.query(
      `
        INSERT INTO tenders (
          customer,
          deadline,
          deadline_time,
          submission_method,
          title,
          declared_price,
          preferred_price,
          our_price,
          documents,
          tender_url,
          technical_proposal,
          reduction,
          is_ready,
          documents_ready,
          workflow_status,
          status,
          description,
          implementation_deadline,
          checklist,
          position
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19::jsonb, $20)
        RETURNING *;
      `,
      [
        payload.customer,
        payload.deadline,
        payload.deadlineTime,
        payload.submissionMethod,
        payload.title,
        payload.declaredPrice,
        payload.preferredPrice,
        payload.ourPrice,
        payload.documents,
        payload.tenderUrl,
        payload.technicalProposal,
        payload.reduction,
        payload.isReady,
        payload.documentsReady,
        payload.workflowStatus,
        payload.status,
        payload.description,
        payload.implementationDeadline,
        JSON.stringify(payload.checklist),
        position,
      ],
    )
    res.status(201).json(mapTender(result.rows[0]))
  } catch (error) {
    next(error)
  }
})

tenderRouter.get('/bookmarks', optionalAuth, requireAuth, async (req, res, next) => {
  try {
    const result = await pool.query(
      `
        SELECT t.*, true AS is_bookmarked
        FROM tender_bookmarks tb
        JOIN tenders t ON t.id = tb.tender_id
        WHERE tb.user_id = $1
        ORDER BY tb.created_at DESC
      `,
      [req.user!.id],
    )
    res.json(result.rows.map(mapTender))
  } catch (error) {
    next(error)
  }
})

tenderRouter.patch('/reorder', async (req, res, next) => {
  const client = await pool.connect()
  try {
    const payload = reorderSchema.parse(req.body)
    await client.query('BEGIN')
    for (const [index, id] of payload.ids.entries()) {
      await client.query(
        'UPDATE tenders SET position = $1, updated_at = now() WHERE id = $2 AND status = $3',
        [index + 1, id, payload.status],
      )
    }
    await client.query('COMMIT')
    const result = await pool.query('SELECT * FROM tenders ORDER BY status ASC, position ASC')
    res.json(result.rows.map(mapTender))
  } catch (error) {
    await client.query('ROLLBACK')
    next(error)
  } finally {
    client.release()
  }
})

tenderRouter.patch('/:id', async (req, res, next) => {
  try {
    const { id } = idSchema.parse(req.params)
    const payload = tenderPatchSchema.parse(req.body)
    const current = await pool.query('SELECT * FROM tenders WHERE id = $1', [id])

    if (!current.rowCount) {
      res.status(404).json({ message: 'Tender not found' })
      return
    }

    const merged = {
      ...mapTender(current.rows[0]),
      ...payload,
    }

    const result = await pool.query(
      `
        UPDATE tenders
        SET
          customer = $1,
          deadline = $2,
          deadline_time = $3,
          submission_method = $4,
          title = $5,
          declared_price = $6,
          preferred_price = $7,
          our_price = $8,
          documents = $9,
          tender_url = $10,
          technical_proposal = $11,
          reduction = $12,
          is_ready = $13,
          documents_ready = $14,
          workflow_status = $15,
          status = $16,
          description = $17,
          implementation_deadline = $18,
          checklist = $19::jsonb,
          updated_at = now()
        WHERE id = $20
        RETURNING *;
      `,
      [
        merged.customer,
        merged.deadline,
        merged.deadlineTime,
        merged.submissionMethod,
        merged.title,
        merged.declaredPrice,
        merged.preferredPrice,
        merged.ourPrice,
        merged.documents,
        merged.tenderUrl,
        merged.technicalProposal,
        merged.reduction,
        merged.isReady,
        merged.documentsReady,
        merged.workflowStatus,
        merged.status,
        merged.description,
        merged.implementationDeadline,
        JSON.stringify(merged.checklist),
        id,
      ],
    )
    res.json(mapTender(result.rows[0]))
  } catch (error) {
    next(error)
  }
})

tenderRouter.patch('/:id/checklist', async (req, res, next) => {
  try {
    const { id } = idSchema.parse(req.params)
    const { checklist } = checklistSchema.parse(req.body)
    const result = await pool.query(
      `
        UPDATE tenders
        SET checklist = $1::jsonb, updated_at = now()
        WHERE id = $2
        RETURNING *;
      `,
      [JSON.stringify(checklist), id],
    )
    if (!result.rowCount) {
      res.status(404).json({ message: 'Tender not found' })
      return
    }
    res.json(mapTender(result.rows[0]))
  } catch (error) {
    next(error)
  }
})

tenderRouter.delete('/:id', async (req, res, next) => {
  try {
    const { id } = idSchema.parse(req.params)
    const result = await pool.query('DELETE FROM tenders WHERE id = $1 RETURNING id', [id])

    if (!result.rowCount) {
      res.status(404).json({ message: 'Tender not found' })
      return
    }

    res.status(204).send()
  } catch (error) {
    next(error)
  }
})

tenderRouter.post('/:id/technical-proposal/generate', optionalAuth, requireAuth, async (req, res, next) => {
  try {
    const { id } = idSchema.parse(req.params)
    const payload = technicalProposalGenerationSchema.parse(req.body)
    const result = await pool.query('SELECT * FROM tenders WHERE id = $1', [id])

    if (!result.rowCount) {
      res.status(404).json({ message: 'Tender not found' })
      return
    }

    const text = await generateTechnicalProposal(mapTender(result.rows[0]), payload.mode)
    res.json({ text })
  } catch (error) {
    next(error)
  }
})

tenderRouter.post('/:id/technical-proposal/generate/stream', optionalAuth, requireAuth, async (req, res, next) => {
  try {
    const { id } = idSchema.parse(req.params)
    const payload = technicalProposalGenerationSchema.parse(req.body)
    const result = await pool.query('SELECT * FROM tenders WHERE id = $1', [id])

    if (!result.rowCount) {
      res.status(404).json({ message: 'Tender not found' })
      return
    }

    const stream = await createTechnicalProposalTextStream(
      mapTender(result.rows[0]),
      payload.mode,
    )

    res.setHeader('Content-Type', 'text/plain; charset=utf-8')
    res.setHeader('Cache-Control', 'no-cache, no-transform')
    res.setHeader('X-Accel-Buffering', 'no')

    for await (const chunk of stream) {
      res.write(chunk)
    }

    res.end()
  } catch (error) {
    if (res.headersSent) {
      res.end()
      return
    }

    next(error)
  }
})

tenderRouter.get('/:id/comments', async (req, res, next) => {
  try {
    const { id } = idSchema.parse(req.params)
    const result = await pool.query(
      `
        SELECT c.*, u.email, u.nickname
        FROM tender_comments c
        JOIN users u ON u.id = c.user_id
        WHERE c.tender_id = $1
        ORDER BY c.created_at ASC
      `,
      [id],
    )
    res.json(result.rows.map(mapComment))
  } catch (error) {
    next(error)
  }
})

tenderRouter.post('/:id/comments', optionalAuth, requireAuth, async (req, res, next) => {
  try {
    const { id } = idSchema.parse(req.params)
    const payload = commentSchema.parse(req.body)
    const result = await pool.query(
      `
        INSERT INTO tender_comments (tender_id, user_id, body)
        VALUES ($1, $2, $3)
        RETURNING *
      `,
      [id, req.user!.id, payload.body],
    )
    const commentWithUser = await pool.query(
      `
        SELECT c.*, u.email, u.nickname
        FROM tender_comments c
        JOIN users u ON u.id = c.user_id
        WHERE c.id = $1
      `,
      [result.rows[0].id],
    )
    res.status(201).json(mapComment(commentWithUser.rows[0]))
  } catch (error) {
    next(error)
  }
})

tenderRouter.get('/:id/attachments', async (req, res, next) => {
  try {
    const { id } = idSchema.parse(req.params)
    const result = await pool.query(
      `
        SELECT id, tender_id, file_name, mime_type, file_size, created_at
        FROM tender_attachments
        WHERE tender_id = $1
        ORDER BY created_at DESC
      `,
      [id],
    )
    res.json(result.rows.map(mapAttachment))
  } catch (error) {
    next(error)
  }
})

tenderRouter.post('/:id/attachments', optionalAuth, requireAuth, async (req, res, next) => {
  try {
    const { id } = idSchema.parse(req.params)
    const payload = attachmentUploadSchema.parse(req.body)
    const fileData = Buffer.from(payload.dataBase64, 'base64')

    if (fileData.byteLength !== payload.size) {
      res.status(400).json({ message: 'Attachment size does not match uploaded data' })
      return
    }

    const result = await pool.query(
      `
        INSERT INTO tender_attachments (tender_id, file_name, mime_type, file_size, file_data)
        VALUES ($1, $2, $3, $4, $5)
        RETURNING id, tender_id, file_name, mime_type, file_size, created_at
      `,
      [id, payload.fileName, payload.mimeType, payload.size, fileData],
    )
    res.status(201).json(mapAttachment(result.rows[0]))
  } catch (error) {
    next(error)
  }
})

tenderRouter.get('/:id/attachments/:attachmentId/download', async (req, res, next) => {
  try {
    const { id } = idSchema.parse({ id: req.params.id })
    const { id: attachmentId } = idSchema.parse({ id: req.params.attachmentId })
    const result = await pool.query(
      `
        SELECT file_name, mime_type, file_data
        FROM tender_attachments
        WHERE id = $1 AND tender_id = $2
      `,
      [attachmentId, id],
    )

    if (!result.rowCount) {
      res.status(404).json({ message: 'Attachment not found' })
      return
    }

    const attachment = result.rows[0]
    res.setHeader('Content-Type', attachment.mime_type)
    res.setHeader(
      'Content-Disposition',
      `attachment; filename*=UTF-8''${encodeURIComponent(attachment.file_name)}`,
    )
    res.send(attachment.file_data)
  } catch (error) {
    next(error)
  }
})

tenderRouter.delete('/:id/attachments/:attachmentId', optionalAuth, requireAuth, async (req, res, next) => {
  try {
    const { id } = idSchema.parse({ id: req.params.id })
    const { id: attachmentId } = idSchema.parse({ id: req.params.attachmentId })
    await pool.query(
      'DELETE FROM tender_attachments WHERE id = $1 AND tender_id = $2',
      [attachmentId, id],
    )
    res.status(204).send()
  } catch (error) {
    next(error)
  }
})

tenderRouter.put('/:id/bookmark', optionalAuth, requireAuth, async (req, res, next) => {
  try {
    const { id } = idSchema.parse(req.params)
    await pool.query(
      `
        INSERT INTO tender_bookmarks (user_id, tender_id)
        VALUES ($1, $2)
        ON CONFLICT DO NOTHING
      `,
      [req.user!.id, id],
    )
    res.status(204).send()
  } catch (error) {
    next(error)
  }
})

tenderRouter.delete('/:id/bookmark', optionalAuth, requireAuth, async (req, res, next) => {
  try {
    const { id } = idSchema.parse(req.params)
    await pool.query(
      'DELETE FROM tender_bookmarks WHERE user_id = $1 AND tender_id = $2',
      [req.user!.id, id],
    )
    res.status(204).send()
  } catch (error) {
    next(error)
  }
})

tenderRouter.post('/:id/archive', async (req, res, next) => {
  try {
    const { id } = idSchema.parse(req.params)
    const result = await setStatus(id, 'archived')
    res.json(mapTender(result.rows[0]))
  } catch (error) {
    next(error)
  }
})

tenderRouter.post('/:id/restore', async (req, res, next) => {
  try {
    const { id } = idSchema.parse(req.params)
    const result = await setStatus(id, 'active')
    res.json(mapTender(result.rows[0]))
  } catch (error) {
    next(error)
  }
})

async function getNextPosition(status: 'active' | 'archived') {
  const result = await pool.query(
    'SELECT COALESCE(MAX(position), 0) + 1 AS next_position FROM tenders WHERE status = $1',
    [status],
  )
  return Number(result.rows[0].next_position)
}

async function setStatus(id: string, status: 'active' | 'archived') {
  const position = await getNextPosition(status)
  const result = await pool.query(
    `
      UPDATE tenders
      SET status = $1, position = $2, updated_at = now()
      WHERE id = $3
      RETURNING *;
    `,
    [status, position, id],
  )
  if (!result.rowCount) {
    throw Object.assign(new Error('Tender not found'), { statusCode: 404 })
  }
  return result
}
