const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  phone: { type: String, required: true, unique: true, trim: true },
  password: { type: String, required: true },
  familyCode: { type: String, required: true, unique: true, length: 6 },
  avatar: { type: String, default: '' },
  cover: { type: String, default: '' },
  bio: { type: String, default: 'RS Voice Call Family Member' },
  privacy: {
    showPhone: { type: Boolean, default: true },
    showLastSeen: { type: Boolean, default: true }
  },
  friends: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  online: { type: Boolean, default: false },
  lastSeen: { type: Date, default: Date.now }
}, { timestamps: true });

module.exports = mongoose.model('User', userSchema);
