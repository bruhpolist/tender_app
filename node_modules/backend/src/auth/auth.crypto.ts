import { randomBytes, scrypt as scryptCallback, timingSafeEqual, createHash } from 'crypto'
import { promisify } from 'util'

const scrypt = promisify(scryptCallback)
const keyLength = 64

export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex')
  const derivedKey = (await scrypt(password, salt, keyLength)) as Buffer
  return `${salt}:${derivedKey.toString('hex')}`
}

export async function verifyPassword(password: string, storedHash: string) {
  const [salt, key] = storedHash.split(':')
  if (!salt || !key) return false

  const derivedKey = (await scrypt(password, salt, keyLength)) as Buffer
  const storedKey = Buffer.from(key, 'hex')

  if (storedKey.length !== derivedKey.length) return false
  return timingSafeEqual(storedKey, derivedKey)
}

export function createSessionToken() {
  return randomBytes(48).toString('base64url')
}

export function hashSessionToken(token: string) {
  return createHash('sha256').update(token).digest('hex')
}
