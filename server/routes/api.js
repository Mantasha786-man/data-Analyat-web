import { Router } from 'express'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import rateLimit from 'express-rate-limit'
import multer from 'multer'
import { v2 as cloudinary } from 'cloudinary'
import sanitizeHtml from 'sanitize-html'
import { Category, Topic, StudyMaterial, InterviewQuestion, ShortcutKey, PracticeSet, Quiz, QuizAttempt, MockTest, Game, Bookmark, Progress, ContactMessage, User } from '../models/index.js'
import { optionalAuth, requireAuth, requireAdmin } from '../middleware/auth.js'

const router = Router()
router.use(optionalAuth)
const contactLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: 'draft-7', legacyHeaders: false, message: { message: 'Too many messages. Please try again later.' } })
const modelMap = { materials: StudyMaterial, 'interview-questions': InterviewQuestion, shortcuts: ShortcutKey, practice: PracticeSet, quizzes: Quiz, 'mock-tests': MockTest, games: Game }
const safeUser = user => ({ id: user._id, name: user.name, email: user.email, role: user.role })
const issueToken = user => jwt.sign({ sub: user._id.toString() }, process.env.JWT_SECRET, { expiresIn: '7d' })
const slugify = value => String(value || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
const asyncRoute = handler => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next)
const escapeRegExp = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const cleanRichText = value => sanitizeHtml(String(value || ''), {
  allowedTags: ['p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'h2', 'h3', 'h4', 'ul', 'ol', 'li', 'blockquote', 'pre', 'code', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'a', 'img', 'hr'],
  allowedAttributes: { a: ['href', 'title'], img: ['src', 'alt', 'width', 'height'], th: ['colspan', 'rowspan'], td: ['colspan', 'rowspan'] },
  allowedSchemes: ['http', 'https', 'mailto'],
})
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 1 }, fileFilter: (_req, file, done) => {
  const allowed = new Set(['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'image/png', 'image/jpeg', 'image/webp'])
  done(allowed.has(file.mimetype) ? null : new Error('Only PDF, DOC, DOCX, PNG, JPG, and WebP files are allowed.'), allowed.has(file.mimetype))
} })
const geminiLimiter = rateLimit({ windowMs: 60 * 1000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false })

router.get('/health', (_req, res) => res.json({ status: 'ok', database: process.env.MONGO_URI ? 'configured' : 'not-configured' }))
router.post('/auth/register', asyncRoute(async (req, res) => {
  const { name, email, password } = req.body
  if (!name?.trim() || !email?.trim() || !password) return res.status(400).json({ message: 'Name, email, and password are required.' })
  if (password.length < 8) return res.status(400).json({ message: 'Password must be at least 8 characters.' })
  const normalizedEmail = email.toLowerCase().trim()
  if (await User.exists({ email: normalizedEmail })) return res.status(409).json({ message: 'An account with this email already exists.' })
  const user = await User.create({ name: name.trim(), email: normalizedEmail, passwordHash: await bcrypt.hash(password, 12) })
  return res.status(201).json({ token: issueToken(user), user: safeUser(user) })
}))
router.post('/auth/login', asyncRoute(async (req, res) => {
  const user = await User.findOne({ email: String(req.body.email || '').toLowerCase().trim() }).select('+passwordHash')
  if (!user || !user.isActive || !await bcrypt.compare(req.body.password || '', user.passwordHash)) return res.status(401).json({ message: 'Email or password is incorrect.' })
  return res.json({ token: issueToken(user), user: safeUser(user) })
}))
router.get('/auth/me', requireAuth, (req, res) => res.json({ user: safeUser(req.user) }))

router.get('/categories', asyncRoute(async (_req, res) => {
  const categories = await Category.find({ status: 'published' }).sort({ order: 1, name: 1 }).lean()
  const counts = await Topic.aggregate([{ $match: { status: 'published' } }, { $group: { _id: '$technology', count: { $sum: 1 } } }])
  const countMap = new Map(counts.map(x => [String(x._id), x.count]))
  res.json({ categories: categories.map(c => ({ ...c, topicCount: countMap.get(String(c._id)) || 0 })) })
}))
router.get('/categories/:slug', asyncRoute(async (req, res) => {
  const category = await Category.findOne({ slug: req.params.slug, status: 'published' }).lean()
  if (!category) return res.status(404).json({ message: 'Technology not found.' })
  return res.json({ category })
}))
router.post('/categories', requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  const category = await Category.create({ ...req.body, slug: slugify(req.body.slug || req.body.name) })
  res.status(201).json({ category })
}))
router.put('/categories/:id', requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  const update = { ...req.body }
  if (update.name || update.slug) update.slug = slugify(update.slug || update.name)
  const category = await Category.findByIdAndUpdate(req.params.id, update, { new: true, runValidators: true })
  if (!category) return res.status(404).json({ message: 'Technology not found.' })
  return res.json({ category })
}))
router.delete('/categories/:id', requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  await Category.findByIdAndDelete(req.params.id)
  await Topic.deleteMany({ technology: req.params.id })
  res.json({ message: 'Technology and its topics deleted.' })
}))

router.get('/topics', asyncRoute(async (req, res) => {
  const filter = { status: req.user?.role === 'admin' ? { $in: ['draft', 'published'] } : 'published' }
  if (req.query.technology) {
    const category = await Category.findOne({ slug: req.query.technology })
    if (!category) return res.json({ topics: [] })
    filter.technology = category._id
  }
  if (req.query.parent === 'root') filter.parent = null
  if (req.query.parent && req.query.parent !== 'root') filter.parent = req.query.parent
  const topics = await Topic.find(filter).sort({ order: 1, title: 1 }).lean()
  return res.json({ topics })
}))
router.post('/topics', requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  const topic = await Topic.create({ ...req.body, slug: slugify(req.body.slug || req.body.title) })
  res.status(201).json({ topic })
}))
router.put('/topics/:id', requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  const update = { ...req.body }
  if (update.title || update.slug) update.slug = slugify(update.slug || update.title)
  const topic = await Topic.findByIdAndUpdate(req.params.id, update, { new: true, runValidators: true })
  if (!topic) return res.status(404).json({ message: 'Topic not found.' })
  return res.json({ topic })
}))
router.delete('/topics/:id', requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  await Topic.findByIdAndDelete(req.params.id)
  res.json({ message: 'Topic deleted.' })
}))

for (const [path, Model] of Object.entries(modelMap)) {
  router.get(`/${path}`, asyncRoute(async (req, res) => {
    const filter = req.user?.role === 'admin' ? {} : { status: 'published' }
    if (req.query.technology) {
      const technology = await Category.findOne({ slug: req.query.technology }).select('_id')
      if (!technology) return res.json({ items: [] })
      filter.technology = technology._id
    }
    if (req.query.topic) filter.topic = req.query.topic
    if (req.query.search) filter.$text = { $search: String(req.query.search).slice(0, 100) }
    if (path === 'shortcuts') {
      const items = await Model.find(filter).sort({ shortcut: 1 }).limit(100).lean()
      return res.json({ items })
    }
    const page = Math.max(1, Number(req.query.page) || 1)
    const hideAnswers = ['quizzes', 'mock-tests', 'games'].includes(path) && req.user?.role !== 'admin'
    const items = await Model.find(filter).select(hideAnswers ? '-questions.answerIndex -questions.explanation' : undefined).sort({ order: 1, createdAt: -1 }).skip((page - 1) * 20).limit(20).lean()
    const total = await Model.countDocuments(filter)
    return res.json({ items: items.map(item => item.content ? { ...item, content: cleanRichText(item.content) } : item), page, pages: Math.ceil(total / 20), total })
  }))
  router.get(`/${path}/:id`, asyncRoute(async (req, res) => {
    const item = await Model.findOne({ _id: req.params.id, ...(req.user?.role === 'admin' ? {} : { status: 'published' }) }).lean()
    if (!item) return res.status(404).json({ message: 'Resource not found.' })
    if (item.content) item.content = cleanRichText(item.content)
    if (['quizzes', 'mock-tests', 'games'].includes(path)) item.questions = item.questions.map(({ answerIndex, explanation, ...question }) => question)
    return res.json({ item })
  }))
  router.post(`/${path}`, requireAuth, requireAdmin, asyncRoute(async (req, res) => {
    const payload = { ...req.body }
    if (typeof payload.content === 'string') payload.content = cleanRichText(payload.content)
    const item = await Model.create(payload)
    res.status(201).json({ item })
  }))
  router.put(`/${path}/:id`, requireAuth, requireAdmin, asyncRoute(async (req, res) => {
    const update = { ...req.body }
    if (typeof update.content === 'string') update.content = cleanRichText(update.content)
    const item = await Model.findByIdAndUpdate(req.params.id, update, { new: true, runValidators: true })
    if (!item) return res.status(404).json({ message: 'Resource not found.' })
    return res.json({ item })
  }))
  router.delete(`/${path}/:id`, requireAuth, requireAdmin, asyncRoute(async (req, res) => {
    await Model.findByIdAndDelete(req.params.id)
    res.json({ message: 'Resource deleted.' })
  }))
}

router.post('/quizzes/:id/submit', requireAuth, asyncRoute(async (req, res) => {
  const quiz = await Quiz.findOne({ _id: req.params.id, status: 'published' }).lean()
  if (!quiz) return res.status(404).json({ message: 'Quiz not found.' })
  const submitted = Array.isArray(req.body.answers) ? req.body.answers : []
  const answers = quiz.questions.map((question, questionIndex) => {
    const answerIndex = Number(submitted[questionIndex])
    return { questionIndex, answerIndex, correct: answerIndex === question.answerIndex }
  })
  const score = answers.filter(answer => answer.correct).length
  await QuizAttempt.create({ user: req.user._id, quiz: quiz._id, title: quiz.title, score, total: quiz.questions.length, answers })
  return res.json({ score, total: quiz.questions.length, percentage: quiz.questions.length ? Math.round(score / quiz.questions.length * 100) : 0, answers: answers.map(answer => ({ ...answer, explanation: quiz.questions[answer.questionIndex]?.explanation || '' })) })
}))
router.post('/mock-tests/:id/submit', requireAuth, asyncRoute(async (req, res) => {
  const test = await MockTest.findOne({ _id: req.params.id, status: 'published' }).lean()
  if (!test) return res.status(404).json({ message: 'Mock test not found.' })
  const submitted = Array.isArray(req.body.answers) ? req.body.answers : []
  const answers = (test.questions || []).map((question, questionIndex) => ({ questionIndex, answerIndex: Number(submitted[questionIndex]), correct: Number(submitted[questionIndex]) === question.answerIndex }))
  const score = answers.filter(answer => answer.correct).length
  await QuizAttempt.create({ user: req.user._id, quiz: test._id, title: test.title, score, total: answers.length, answers })
  return res.json({ score, total: answers.length, percentage: answers.length ? Math.round(score / answers.length * 100) : 0, answers: answers.map(answer => ({ ...answer, explanation: test.questions[answer.questionIndex]?.explanation || '' })) })
}))
router.post('/games/:id/submit', requireAuth, asyncRoute(async (req, res) => {
  const game = await Game.findOne({ _id: req.params.id, status: 'published' }).lean()
  if (!game) return res.status(404).json({ message: 'Game not found.' })
  const submitted = Array.isArray(req.body.answers) ? req.body.answers : []
  const answers = (game.questions || []).map((question, questionIndex) => ({ questionIndex, answerIndex: Number(submitted[questionIndex]), correct: Number(submitted[questionIndex]) === question.answerIndex }))
  const score = answers.filter(answer => answer.correct).length
  await QuizAttempt.create({ user: req.user._id, quiz: game._id, title: game.title, score, total: answers.length, answers })
  return res.json({ score, total: answers.length, percentage: answers.length ? Math.round(score / answers.length * 100) : 0 })
}))

router.post('/contact', contactLimit, asyncRoute(async (req, res) => {
  const { name, email, subject, message } = req.body
  if (![name, email, subject, message].every(value => typeof value === 'string' && value.trim())) return res.status(400).json({ message: 'Please complete every field.' })
  const saved = await ContactMessage.create({ name: name.trim(), email: email.trim(), subject: subject.trim(), message: message.trim() })
  if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.CONTACT_RECEIVER_EMAIL) {
    const nodemailer = await import('nodemailer')
    const transport = nodemailer.createTransport({ host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT) || 587, secure: Number(process.env.SMTP_PORT) === 465, auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } })
    await transport.sendMail({ from: process.env.SMTP_USER, to: process.env.CONTACT_RECEIVER_EMAIL, replyTo: email.trim(), subject: `[DATAWITH ME] ${subject.trim()}`, text: `From: ${name.trim()} <${email.trim()}>\n\n${message.trim()}` })
  }
  res.status(201).json({ message: 'Your message has been received.', id: saved._id })
}))
router.get('/contact', requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  const messages = await ContactMessage.find().sort({ createdAt: -1 }).limit(100).lean()
  res.json({ messages })
}))
router.patch('/contact/:id', requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  const message = await ContactMessage.findByIdAndUpdate(req.params.id, { status: req.body.status }, { new: true, runValidators: true })
  if (!message) return res.status(404).json({ message: 'Message not found.' })
  return res.json({ message })
}))

router.get('/public/overview', asyncRoute(async (_req, res) => {
  const [technologyCount, materialCount, interviewCount, practiceCount, quizCount, mockCount, gameCount] = await Promise.all([
    Category.countDocuments({ status: 'published' }), StudyMaterial.countDocuments({ status: 'published' }), InterviewQuestion.countDocuments({ status: 'published' }), PracticeSet.countDocuments({ status: 'published' }), Quiz.countDocuments({ status: 'published' }), MockTest.countDocuments({ status: 'published' }), Game.countDocuments({ status: 'published' }),
  ])
  const students = await User.countDocuments({ role: 'student', isActive: true })
  return res.json({ technologyCount, resourceCount: materialCount + interviewCount + practiceCount + quizCount + mockCount + gameCount, activeStudents: students })
}))

router.post('/uploads', requireAuth, requireAdmin, (req, res, next) => upload.single('file')(req, res, error => error ? res.status(400).json({ message: error.message }) : next()), asyncRoute(async (req, res) => {
  if (!req.file) return res.status(400).json({ message: 'Choose a file to upload.' })
  const required = ['CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET']
  if (required.some(key => !process.env[key])) return res.status(503).json({ message: 'Cloudinary upload is not configured.' })
  cloudinary.config({ cloud_name: process.env.CLOUDINARY_CLOUD_NAME, api_key: process.env.CLOUDINARY_API_KEY, api_secret: process.env.CLOUDINARY_API_SECRET, secure: true })
  const result = await new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream({ resource_type: 'auto', folder: 'datawithme', allowed_formats: ['pdf', 'doc', 'docx', 'png', 'jpg', 'jpeg', 'webp'] }, (error, data) => error ? reject(error) : resolve(data))
    stream.end(req.file.buffer)
  })
  return res.status(201).json({ file: { url: result.secure_url, publicId: result.public_id, name: req.file.originalname, mimeType: req.file.mimetype, size: req.file.size } })
}))

const aiPrompts = {
  content: input => `Create clear educational study notes for ${input.technology || 'data analytics'} on the topic ${input.topic || 'the supplied topic'}. Include a short description, headings, practical examples, and common mistakes. Return a concise useful draft. Context: ${input.context || ''}`,
  quiz: input => `Create ${Math.min(20, Math.max(3, Number(input.count) || 5))} multiple-choice questions for ${input.technology || 'data analytics'} on ${input.topic || 'the supplied topic'}, difficulty ${input.difficulty || 'beginner'}. Return only valid JSON as an array with objects {"prompt":string,"options":string[4],"answerIndex":integer 0-3,"explanation":string}. Context: ${input.context || ''}`,
  questions: input => `Create ${Math.min(20, Math.max(3, Number(input.count) || 5))} interview questions and concise answers for ${input.technology || 'data analytics'} on ${input.topic || 'the supplied topic'}, difficulty ${input.difficulty || 'beginner'}. Return only valid JSON as an array of objects {"question":string,"answer":string,"explanation":string}. Context: ${input.context || ''}`,
}
for (const [kind, makePrompt] of Object.entries(aiPrompts)) router.post(`/ai/generate-${kind === 'content' ? 'content' : kind}`, requireAuth, requireAdmin, geminiLimiter, asyncRoute(async (req, res) => {
  if (!process.env.GEMINI_API_KEY) return res.status(503).json({ message: 'Gemini is not configured. Add GEMINI_API_KEY to server/.env.' })
  const input = Object.fromEntries(Object.entries(req.body || {}).map(([key, value]) => [key, typeof value === 'string' ? value.slice(0, 4000) : value]))
  const response = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
    body: JSON.stringify({ model: process.env.GEMINI_MODEL || 'gemini-helium', input: makePrompt(input), store: false }), signal: AbortSignal.timeout(60000),
  })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok) return res.status(502).json({ message: payload.error?.message || 'Gemini generation failed.' })
  return res.json({ draft: payload.output_text || payload.steps?.map(step => step.text || '').join('\n') || '', model: process.env.GEMINI_MODEL || 'gemini-helium' })
}))

router.get('/search', asyncRoute(async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 100)
  if (!q) return res.json({ results: [] })
  const [categories, topics, materials, interviews, shortcuts, practice, quizzes] = await Promise.all([
    Category.find({ status: 'published', $text: { $search: q } }).limit(8).lean(),
    Topic.find({ status: 'published', $text: { $search: q } }).limit(10).lean(),
    StudyMaterial.find({ status: 'published', $text: { $search: q } }).limit(10).lean(),
    InterviewQuestion.find({ status: 'published', $text: { $search: q } }).limit(10).lean(),
    ShortcutKey.find({ status: 'published', $or: [{ shortcut: new RegExp(escapeRegExp(q), 'i') }, { description: new RegExp(escapeRegExp(q), 'i') }] }).limit(10).lean(),
    PracticeSet.find({ status: 'published', $text: { $search: q } }).limit(8).lean(),
    Quiz.find({ status: 'published', $text: { $search: q } }).limit(8).lean(),
  ])
  const results = [
    ...categories.map(item => ({ ...item, type: 'Technology', href: `/technology/${item.slug}/materials` })),
    ...topics.map(item => ({ ...item, type: 'Topic', href: `/technology/${item.technology}/materials?topic=${item._id}` })),
    ...materials.map(item => ({ ...item, type: 'Study material', href: `/resource/${item._id}` })),
    ...interviews.map(item => ({ ...item, type: 'Interview question', href: `/resource/${item._id}` })),
    ...shortcuts.map(item => ({ ...item, title: item.shortcut, type: 'Shortcut key', href: `/resource/${item._id}` })),
    ...practice.map(item => ({ ...item, type: 'Practice', href: `/resource/${item._id}` })),
    ...quizzes.map(item => ({ ...item, type: 'Quiz', href: `/technology/${item.technology}/quizzes` })),
  ]
  return res.json({ results })
}))
router.get('/resources/:id', asyncRoute(async (req, res) => {
  for (const [type, Model] of [['study material', StudyMaterial], ['interview question', InterviewQuestion], ['shortcut', ShortcutKey], ['practice set', PracticeSet], ['quiz', Quiz], ['mock test', MockTest], ['game', Game]]) {
    const resource = await Model.findOne({ _id: req.params.id, status: 'published' }).lean().catch(() => null)
    if (resource) {
      if (resource.content) resource.content = cleanRichText(resource.content)
      if (['quiz', 'mock test', 'game'].includes(type)) resource.questions = (resource.questions || []).map(({ answerIndex, explanation, ...question }) => question)
      return res.json({ resource: { ...resource, type } })
    }
  }
  return res.status(404).json({ message: 'Published resource not found.' })
}))

router.get('/student/dashboard', requireAuth, asyncRoute(async (req, res) => {
  const [completedTopics, attempts, bookmarks] = await Promise.all([Progress.countDocuments({ user: req.user._id }), QuizAttempt.find({ user: req.user._id }).lean(), Bookmark.countDocuments({ user: req.user._id })])
  const totalTopics = await Topic.countDocuments({ status: 'published' })
  const averageScore = attempts.length ? Math.round(attempts.reduce((sum, item) => sum + (item.total ? item.score / item.total * 100 : 0), 0) / attempts.length) : null
  return res.json({ completedTopics, quizAttempts: attempts.length, bookmarks, averageScore, progressPercent: totalTopics ? Math.round(completedTopics / totalTopics * 100) : 0 })
}))
router.get('/student/progress', requireAuth, asyncRoute(async (req, res) => res.json({ progress: await Progress.find({ user: req.user._id }).populate('topic', 'title slug technology').lean() })))
router.get('/student/history', requireAuth, asyncRoute(async (req, res) => res.json({ history: await QuizAttempt.find({ user: req.user._id }).populate('quiz', 'title').sort({ createdAt: -1 }).limit(50).lean() })))
router.get('/student/bookmarks', requireAuth, asyncRoute(async (req, res) => {
  const saved = await Bookmark.find({ user: req.user._id }).sort({ createdAt: -1 }).lean()
  const bookmarkModels = { material: StudyMaterial, interview: InterviewQuestion, practice: PracticeSet, quiz: Quiz, 'mock-test': MockTest, game: Game }
  const bookmarks = await Promise.all(saved.map(async bookmark => ({
    ...bookmark,
    item: await bookmarkModels[bookmark.resourceType].findById(bookmark.resource).select('title description status').lean(),
  })))
  res.json({ bookmarks: bookmarks.filter(bookmark => bookmark.item) })
}))
router.post('/student/bookmarks', requireAuth, asyncRoute(async (req, res) => {
  const { resourceType, resource } = req.body
  if (!['material', 'interview', 'practice', 'quiz', 'mock-test', 'game'].includes(resourceType)) return res.status(400).json({ message: 'Invalid resource type.' })
  const bookmark = await Bookmark.findOneAndUpdate({ user: req.user._id, resourceType, resource }, { user: req.user._id, resourceType, resource }, { upsert: true, new: true, runValidators: true })
  return res.status(201).json({ bookmark })
}))
router.delete('/student/bookmarks/:id', requireAuth, asyncRoute(async (req, res) => {
  await Bookmark.deleteOne({ _id: req.params.id, user: req.user._id })
  res.json({ message: 'Bookmark removed.' })
}))
router.post('/student/progress', requireAuth, asyncRoute(async (req, res) => {
  if (!await Topic.exists({ _id: req.body.topic, status: 'published' })) return res.status(404).json({ message: 'Topic not found.' })
  const progress = await Progress.findOneAndUpdate({ user: req.user._id, topic: req.body.topic }, { user: req.user._id, topic: req.body.topic }, { upsert: true, new: true })
  return res.status(201).json({ progress })
}))

router.get('/admin/overview', requireAuth, requireAdmin, asyncRoute(async (_req, res) => {
  const [students, technologies, topics, materials, interviews, shortcuts, practice, quizzes, mockTests, games, recentActivity] = await Promise.all([
    User.countDocuments({ role: 'student' }), Category.countDocuments(), Topic.countDocuments(), StudyMaterial.countDocuments(), InterviewQuestion.countDocuments(), ShortcutKey.countDocuments(), PracticeSet.countDocuments(), Quiz.countDocuments(), MockTest.countDocuments(), Game.countDocuments(), QuizAttempt.find().populate('user', 'name').populate('quiz', 'title').sort({ createdAt: -1 }).limit(8).lean(),
  ])
  return res.json({ counts: { students, technologies, topics, materials, interviews, shortcuts, practice, quizzes, mockTests, games }, recentActivity })
}))
router.get('/admin/students', requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1)
  const filter = { role: 'student' }
  if (req.query.search) filter.$or = [{ name: new RegExp(String(req.query.search).slice(0, 80), 'i') }, { email: new RegExp(String(req.query.search).slice(0, 80), 'i') }]
  const [students, total] = await Promise.all([User.find(filter).select('-passwordHash').sort({ createdAt: -1 }).skip((page - 1) * 20).limit(20).lean(), User.countDocuments(filter)])
  res.json({ students, total, page, pages: Math.ceil(total / 20) })
}))
router.patch('/admin/students/:id', requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  const user = await User.findOneAndUpdate({ _id: req.params.id, role: 'student' }, { isActive: Boolean(req.body.isActive) }, { new: true }).select('-passwordHash')
  if (!user) return res.status(404).json({ message: 'Student not found.' })
  res.json({ student: user })
}))

export default router
