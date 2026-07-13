import { z } from 'zod'

export const emailSchema = z.string().trim().email().toLowerCase()

export const registerSchema = z.object({
  email: emailSchema,
  password: z.string().min(3),
})

export const loginSchema = registerSchema

export const profileSchema = z.object({
  nickname: z.string().trim().min(1).max(80),
})

export const passwordSchema = z.object({
  password: z.string().min(3),
})
