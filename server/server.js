import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import mongoose from 'mongoose'
import apiRouter from './routes/api.js'
import { Category } from './models/index.js'
import { User } from './models/index.js'
import bcrypt from 'bcryptjs'

const app = express()
const port = Number(process.env.PORT) || 5000
if (!process.env.JWT_SECRET) console.warn('JWT_SECRET is not set. Set it in server/.env before using authentication.')

app.set('trust proxy', 1)
app.use(helmet())
app.use(cors({ origin: process.env.CLIENT_URL?.split(',').map(value => value.trim()) || ['http://localhost:5173'] }))
app.use(express.json({ limit: '1mb' }))
app.use('/api', apiRouter)
app.use((error, _req, res, _next) => {
  if (error?.code === 11000) return res.status(409).json({ message: 'A record with that value already exists.' })
  if (error?.name === 'ValidationError') return res.status(400).json({ message: error.message })
  if (error?.name === 'CastError') return res.status(400).json({ message: 'Invalid record id.' })
  console.error(error)
  return res.status(500).json({ message: 'Something went wrong. Please try again.' })
})

async function start() {
  if (process.env.MONGO_URI) {
    try {
      await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 8000 })
      console.log('MongoDB connected.')
      if (process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD) {
        const email = process.env.ADMIN_EMAIL.toLowerCase().trim()
        const admin = await User.findOne({ email }).select('+passwordHash')
        const passwordMatches = admin && await bcrypt.compare(process.env.ADMIN_PASSWORD, admin.passwordHash)
        if (!admin) await User.create({ name: process.env.ADMIN_NAME || 'Administrator', email, passwordHash: await bcrypt.hash(process.env.ADMIN_PASSWORD, 12), role: 'admin' })
        else {
          admin.name = process.env.ADMIN_NAME || admin.name || 'Administrator'
          admin.role = 'admin'
          admin.isActive = true
          if (!passwordMatches) admin.passwordHash = await bcrypt.hash(process.env.ADMIN_PASSWORD, 12)
          await admin.save()
        }
      }
      if (process.env.SEED_DEFAULT_TECHNOLOGIES === 'true') {
        const seed = [
          { name: 'Excel', slug: 'excel', color: '#14835c', icon: 'X', order: 1 },
          { name: 'SQL', slug: 'sql', color: '#4488d1', icon: 'DB', order: 2 },
          { name: 'Python', slug: 'python', color: '#d09b27', icon: 'Py', order: 3 },
          { name: 'Power BI', slug: 'power-bi', color: '#c59a17', icon: 'BI', order: 4 },
          { name: 'Tableau', slug: 'tableau', color: '#397fb6', icon: 'T', order: 5 },
        ]
        for (const technology of seed) await Category.updateOne({ slug: technology.slug }, { $setOnInsert: technology }, { upsert: true })
      }
    } catch (error) {
      console.error('MongoDB connection failed:', error.message)
      process.exit(1)
    }
  } else {
    console.warn('MONGO_URI is not set. API started without database access; add a rotated Atlas URI to server/.env.')
  }
  app.listen(port, () => console.log(`DATAWITH ME API listening at http://localhost:${port}`))
}

start()
