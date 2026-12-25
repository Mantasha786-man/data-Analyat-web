import mongoose from 'mongoose'

const { Schema, model } = mongoose
const baseOptions = { timestamps: true, versionKey: false }

export const User = model('User', new Schema({
  name: { type: String, required: true, trim: true, maxlength: 100 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ['student', 'admin'], default: 'student' },
  isActive: { type: Boolean, default: true },
}, baseOptions))

export const Category = model('Category', new Schema({
  name: { type: String, required: true, trim: true, unique: true },
  slug: { type: String, required: true, trim: true, lowercase: true, unique: true },
  description: { type: String, maxlength: 500, default: '' },
  color: { type: String, default: '#715ee8' },
  icon: { type: String, default: '' },
  status: { type: String, enum: ['draft', 'published'], default: 'published' },
  order: { type: Number, default: 0 },
}, baseOptions))
Category.schema.index({ name: 'text', description: 'text' })

export const Topic = model('Topic', new Schema({
  technology: { type: Schema.Types.ObjectId, ref: 'Category', required: true, index: true },
  parent: { type: Schema.Types.ObjectId, ref: 'Topic', default: null },
  title: { type: String, required: true, trim: true, maxlength: 180 },
  slug: { type: String, required: true, lowercase: true, trim: true },
  description: { type: String, default: '', maxlength: 1000 },
  order: { type: Number, default: 0 },
  status: { type: String, enum: ['draft', 'published'], default: 'draft' },
}, baseOptions))
Topic.schema.index({ technology: 1, slug: 1 }, { unique: true })
Topic.schema.index({ title: 'text', description: 'text' })

const contentSchema = new Schema({
  technology: { type: Schema.Types.ObjectId, ref: 'Category', required: true, index: true },
  topic: { type: Schema.Types.ObjectId, ref: 'Topic', default: null, index: true },
  title: { type: String, required: true, trim: true, maxlength: 180, index: 'text' },
  slug: { type: String, trim: true, lowercase: true },
  description: { type: String, default: '', maxlength: 2000 },
  content: { type: String, default: '' },
  difficulty: { type: String, enum: ['beginner', 'intermediate', 'advanced'], default: 'beginner' },
  status: { type: String, enum: ['draft', 'published'], default: 'draft', index: true },
  order: { type: Number, default: 0 },
  file: { url: String, publicId: String, name: String, mimeType: String, size: Number },
  image: { url: String, publicId: String, name: String, mimeType: String, size: Number },
}, baseOptions)
contentSchema.index({ title: 'text', description: 'text', content: 'text' })

export const StudyMaterial = model('StudyMaterial', contentSchema)
export const InterviewQuestion = model('InterviewQuestion', contentSchema)
export const PracticeSet = model('PracticeSet', contentSchema)
export const MockTest = model('MockTest', new Schema({
  ...contentSchema.obj,
  questions: [{ prompt: { type: String, required: true }, options: [{ type: String }], answerIndex: { type: Number, min: 0 }, explanation: String }],
  timeLimit: { type: Number, min: 0, default: 0 },
}, baseOptions))
export const Game = model('Game', new Schema({
  ...contentSchema.obj,
  questions: [{ prompt: { type: String, required: true }, options: [{ type: String }], answerIndex: { type: Number, min: 0 }, explanation: String }],
}, baseOptions))
export const Quiz = model('Quiz', new Schema({
  ...contentSchema.obj,
  questions: [{ prompt: { type: String, required: true }, options: [{ type: String }], answerIndex: { type: Number, min: 0 }, explanation: String }],
  timeLimit: { type: Number, min: 0, default: 0 },
}, baseOptions))
export const ShortcutKey = model('ShortcutKey', new Schema({
  technology: { type: Schema.Types.ObjectId, ref: 'Category', required: true, index: true },
  topic: { type: Schema.Types.ObjectId, ref: 'Topic', default: null },
  shortcut: { type: String, required: true, trim: true, maxlength: 80 },
  description: { type: String, required: true, trim: true, maxlength: 300 },
  operatingSystem: { type: String, default: 'All' },
  status: { type: String, enum: ['draft', 'published'], default: 'draft', index: true },
}, baseOptions))

export const QuizAttempt = model('QuizAttempt', new Schema({
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  quiz: { type: Schema.Types.ObjectId, ref: 'Quiz', required: true },
  title: { type: String, default: '' },
  score: { type: Number, min: 0, required: true },
  total: { type: Number, min: 0, required: true },
  answers: [{ questionIndex: Number, answerIndex: Number, correct: Boolean }],
}, baseOptions))
export const Bookmark = model('Bookmark', new Schema({
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  resourceType: { type: String, enum: ['material', 'interview', 'practice', 'quiz', 'mock-test', 'game'], required: true },
  resource: { type: Schema.Types.ObjectId, required: true },
}, baseOptions).index({ user: 1, resourceType: 1, resource: 1 }, { unique: true }))
export const Progress = model('Progress', new Schema({
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  topic: { type: Schema.Types.ObjectId, ref: 'Topic', required: true },
  completedAt: { type: Date, default: Date.now },
}, baseOptions).index({ user: 1, topic: 1 }, { unique: true }))
export const ContactMessage = model('ContactMessage', new Schema({
  name: { type: String, required: true, trim: true, maxlength: 100 },
  email: { type: String, required: true, lowercase: true, trim: true, maxlength: 200 },
  subject: { type: String, required: true, trim: true, maxlength: 160 },
  message: { type: String, required: true, trim: true, maxlength: 3000 },
  status: { type: String, enum: ['new', 'read', 'archived'], default: 'new' },
}, baseOptions))
