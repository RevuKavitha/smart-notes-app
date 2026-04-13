import mongoose from 'mongoose';

const NoteSchema = new mongoose.Schema({
  title: {
    type: String,
    required: true,
  },
  titleLowercase: {
    type: String,
    index: true,
  },
  content: {
    type: String,
    required: true,
  },
  tags: {
    type: [String],
    default: [],
  },
  favorite: {
    type: Boolean,
    default: false,
  },
  isPinned: {
    type: Boolean,
    default: false,
  },
  isArchived: {
    type: Boolean,
    default: false,
  },
  isDeleted: {
    type: Boolean,
    default: false,
  },
  deletedAt: {
    type: Date,
    default: null,
  },
  reminderAt: {
    type: Date,
    default: null,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
  updatedAt: {
    type: Date,
    default: Date.now,
  },
});

NoteSchema.pre('save', function setDerivedFields() {
  this.updatedAt = new Date();
  if (typeof this.title === 'string') {
    this.titleLowercase = this.title.trim().toLowerCase();
  }
});

NoteSchema.pre('findOneAndUpdate', function setUpdatedAt() {
  const update = this.getUpdate() || {};
  if (Array.isArray(update)) {
    return;
  }

  const hasOperator = Object.keys(update).some((key) => key.startsWith('$'));
  const normalizedUpdate = hasOperator ? { ...update } : { $set: { ...update } };
  if (!normalizedUpdate.$set) {
    normalizedUpdate.$set = {};
  }

  normalizedUpdate.$set.updatedAt = new Date();
  if (typeof normalizedUpdate.$set.title === 'string') {
    normalizedUpdate.$set.titleLowercase = normalizedUpdate.$set.title.trim().toLowerCase();
  }

  this.setUpdate(normalizedUpdate);
});

const Note = mongoose.models.Note || mongoose.model('Note', NoteSchema);

export default Note;
