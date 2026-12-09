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
  tenderImportSchema,
  tenderPatchSchema,
  tenderPayloadSchema,
} from './tender.schema'
import {
  createTechnicalProposalTextStream,
  generateTechnicalProposal,
} from './technical-proposal.service'
import { getTenderAnalysis, refreshTenderAnalysis } from './tender-analysis.service'
import { parseTenderFromUrl } from './tender-import.service'

export const tenderRouter = Router()

const idSchema = z.object({ id: z.string().uuid() })

tenderRouter.get('/', optionalAuth, async (req, res, next) => {
  try {
    const result = await pool.query(`
      SELECT
        t.*,
        au.email AS assignee_email,
        au.nickname AS assignee_nickname,
        CASE
          WHEN $1::uuid IS NULL THEN false
          ELSE tb.user_id IS NOT NULL
        END AS is_bookmarked
      FROM tenders t
      LEFT JOIN users au ON au.id = t.assignee_user_id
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
          tender_source,
          technical_proposal,
          reduction,
          is_ready,
          documents_ready,
          workflow_status,
          outcome_reason,
          outcome_competitor,
          assignee_user_id,
          status,
          description,
          implementation_deadline,
          provided_documents,
          checklist,
          position
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23::jsonb, $24::jsonb, $25)
        RETURNING *,
          (SELECT email FROM users WHERE id = assignee_user_id) AS assignee_email,
          (SELECT nickname FROM users WHERE id = assignee_user_id) AS assignee_nickname;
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
        payload.tenderSource,
        payload.technicalProposal,
        payload.reduction,
        payload.isReady,
        payload.documentsReady,
        payload.workflowStatus,
        payload.outcomeReason,
        payload.outcomeCompetitor,
        payload.assigneeUserId,
        payload.status,
        payload.description,
        payload.implementationDeadline,
        JSON.stringify(payload.providedDocuments),
        JSON.stringify(payload.checklist),
        position,
      ],
    )
    res.status(201).json(mapTender(result.rows[0]))
  } catch (error) {
    next(error)
  }
})

tenderRouter.post('/import', optionalAuth, requireAuth, async (req, res, next) => {
  try {
    const payload = await parseTenderFromUrl(tenderImportSchema.parse(req.body))
    const position = await getNextPosition(payload.status)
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
          tender_source,
          technical_proposal,
          reduction,
          is_ready,
          documents_ready,
          workflow_status,
          outcome_reason,
          outcome_competitor,
          assignee_user_id,
          status,
          description,
          implementation_deadline,
          provided_documents,
          checklist,
          position
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23::jsonb, $24::jsonb, $25)
        RETURNING *,
          (SELECT email FROM users WHERE id = assignee_user_id) AS assignee_email,
          (SELECT nickname FROM users WHERE id = assignee_user_id) AS assignee_nickname;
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
        payload.tenderSource,
        payload.technicalProposal,
        payload.reduction,
        payload.isReady,
        payload.documentsReady,
        payload.workflowStatus,
        payload.outcomeReason,
        payload.outcomeCompetitor,
        payload.assigneeUserId,
        payload.status,
        payload.description,
        payload.implementationDeadline,
        JSON.stringify(payload.providedDocuments),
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
        SELECT
          t.*,
          au.email AS assignee_email,
          au.nickname AS assignee_nickname,
          true AS is_bookmarked
        FROM tender_bookmarks tb
        JOIN tenders t ON t.id = tb.tender_id
        LEFT JOIN users au ON au.id = t.assignee_user_id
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

tenderRouter.get('/assigned/me', optionalAuth, requireAuth, async (req, res, next) => {
  try {
    const result = await pool.query(
      `
        SELECT
          t.*,
          au.email AS assignee_email,
          au.nickname AS assignee_nickname,
          CASE
            WHEN tb.user_id IS NULL THEN false
            ELSE true
          END AS is_bookmarked
        FROM tenders t
        LEFT JOIN users au ON au.id = t.assignee_user_id
        LEFT JOIN tender_bookmarks tb
          ON tb.tender_id = t.id AND tb.user_id = $1
        WHERE t.assignee_user_id = $1
        ORDER BY t.status ASC, t.position ASC, t.updated_at DESC
      `,
      [req.user!.id],
    )
    res.json(result.rows.map(mapTender))
  } catch (error) {
    next(error)
  }
})

tenderRouter.get('/analysis', async (_req, res, next) => {
  try {
    const analysis = await getTenderAnalysis()
    res.json(analysis)
  } catch (error) {
    next(error)
  }
})

tenderRouter.post('/analysis/refresh', optionalAuth, requireAuth, async (_req, res, next) => {
  try {
    const analysis = await refreshTenderAnalysis()
    res.json(analysis)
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

    const currentTender = mapTender(current.rows[0])
    const merged = {
      ...currentTender,
      ...payload,
    }
    const shouldArchiveForOutcome =
      payload.workflowStatus === 'passed' ||
      payload.workflowStatus === 'not_passed' ||
      payload.workflowStatus === 'not_held' ||
      payload.workflowStatus === 'cancelled'

    if (shouldArchiveForOutcome) {
      merged.status = 'archived'
    }

    if (merged.workflowStatus === 'not_passed' && !merged.outcomeReason.trim()) {
      res.status(400).json({ message: 'Outcome reason is required for lost tenders' })
      return
    }

    const position =
      payload.position ??
      (merged.status !== currentTender.status
        ? await getNextPosition(merged.status)
        : merged.position)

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
          tender_source = $11,
          technical_proposal = $12,
          reduction = $13,
          is_ready = $14,
          documents_ready = $15,
          workflow_status = $16,
          outcome_reason = $17,
          outcome_competitor = $18,
          assignee_user_id = $19,
          status = $20,
          description = $21,
          implementation_deadline = $22,
          provided_documents = $23::jsonb,
          checklist = $24::jsonb,
          position = $25,
          updated_at = now()
        WHERE id = $26
        RETURNING *,
          (SELECT email FROM users WHERE id = assignee_user_id) AS assignee_email,
          (SELECT nickname FROM users WHERE id = assignee_user_id) AS assignee_nickname;
      `,
      [
        merged.customer,
        merged.deadline || null,
        merged.deadlineTime,
        merged.submissionMethod,
        merged.title,
        merged.declaredPrice,
        merged.preferredPrice,
        merged.ourPrice,
        merged.documents,
        merged.tenderUrl,
        merged.tenderSource,
        merged.technicalProposal,
        merged.reduction,
        merged.isReady,
        merged.documentsReady,
        merged.workflowStatus,
        merged.outcomeReason,
        merged.outcomeCompetitor,
        merged.assigneeUserId,
        merged.status,
        merged.description,
        merged.implementationDeadline,
        JSON.stringify(merged.providedDocuments),
        JSON.stringify(merged.checklist),
        position,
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
        RETURNING *,
          (SELECT email FROM users WHERE id = assignee_user_id) AS assignee_email,
          (SELECT nickname FROM users WHERE id = assignee_user_id) AS assignee_nickname;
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

tenderRouter.patch('/:id/comments/:commentId', optionalAuth, requireAuth, async (req, res, next) => {
  try {
    const { id } = idSchema.parse({ id: req.params.id })
    const { id: commentId } = idSchema.parse({ id: req.params.commentId })
    const payload = commentSchema.parse(req.body)
    const result = await pool.query(
      `
        UPDATE tender_comments
        SET body = $1, updated_at = now()
        WHERE id = $2 AND tender_id = $3 AND user_id = $4
        RETURNING *
      `,
      [payload.body, commentId, id, req.user!.id],
    )

    if (!result.rowCount) {
      res.status(404).json({ message: 'Comment not found' })
      return
    }

    const commentWithUser = await pool.query(
      `
        SELECT c.*, u.email, u.nickname
        FROM tender_comments c
        JOIN users u ON u.id = c.user_id
        WHERE c.id = $1
      `,
      [result.rows[0].id],
    )
    res.json(mapComment(commentWithUser.rows[0]))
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
      RETURNING *,
        (SELECT email FROM users WHERE id = assignee_user_id) AS assignee_email,
        (SELECT nickname FROM users WHERE id = assignee_user_id) AS assignee_nickname;
    `,
    [status, position, id],
  )
  if (!result.rowCount) {
    throw Object.assign(new Error('Tender not found'), { statusCode: 404 })
  }
  return result
}
