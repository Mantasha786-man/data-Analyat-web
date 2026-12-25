import jwt from 'jsonwebtoken'
import { User } from '../models/index.js'

export async function optionalAuth(req, _res, next) {
  try {
    const token = req.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1]
    if (token) {
      const payload = jwt.verify(token, process.env.JWT_SECRET)
      req.user = await User.findById(payload.sub)
    }
  } catch {
    req.user = null
  }
  return next()
}

export async function requireAuth(req, res, next) {
  try {
    const token = req.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1]
    if (!token) return res.status(401).json({ message: 'Please log in to continue.' })
    const payload = jwt.verify(token, process.env.JWT_SECRET)
    const user = await User.findById(payload.sub)
    if (!user || !user.isActive) return res.status(401).json({ message: 'This account is unavailable.' })
    req.user = user
    return next()
  } catch {
    return res.status(401).json({ message: 'Your session expired. Please log in again.' })
  }
}

export function requireAdmin(req, res, next) {
  if (req.user?.role !== 'admin') return res.status(403).json({ message: 'Administrator access required.' })
  return next()
}
