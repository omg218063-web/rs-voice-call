const mongoose = require('mongoose');

const callLogSchema = new mongoose.Schema({
  caller: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  receiver: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  type: { type: String, enum: ['audio', 'video', 'screen'], default: 'audio' },
  durationSec: { type: Number, default: 0 },
  status: { type: String, enum: ['completed', 'missed', 'rejected'], default: 'completed' }
}, { timestamps: true });

module.exports = mongoose.model('CallLog', callLogSchema);
