import mongoose from 'mongoose';
const { Schema } = mongoose;

export const User = mongoose.models.User || mongoose.model('User', new Schema({
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true },
}, { timestamps: true }));

const kitSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  dedupeKey: { type: String, required: true },
  status: { type: String, enum: ['queued', 'running', 'ready', 'failed'], default: 'queued', index: true },
  error: { type: Schema.Types.Mixed, default: null },
  progress: { type: [Schema.Types.Mixed], default: [] },   // [{step,status,detail,at}]
  input: { type: Schema.Types.Mixed, required: true },     // {jd, company_url, days}
  title: { type: String, default: '' },
  company: { type: String, default: '' },
  kit: { type: Schema.Types.Mixed, default: null },        // Appendix A structure (+ extensions)
  context: { type: Schema.Types.Mixed, default: null },    // crawled page text etc., kept server-side for regeneration
  practice: { type: Schema.Types.Mixed, default: {} },     // cardId → SM-2-lite state
  regen: { type: Schema.Types.Mixed, default: {} },        // section key → {status,at,error}
  rev: { type: Number, default: 0 },                       // compare-and-swap counter for kit edits
}, { timestamps: true, minimize: false });
kitSchema.index({ userId: 1, dedupeKey: 1 }, { unique: true }); // identical submissions collapse to one kit, even under races

export const Kit = mongoose.models.Kit || mongoose.model('Kit', kitSchema);
