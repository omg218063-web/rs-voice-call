require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const mongoose = require('mongoose');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const path = require('path');

const User = require('./models/User');
const Message = require('./models/Message');
const CallLog = require('./models/CallLog');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] }
});

app.use(cors());
app.use(express.json({ limit: '5mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'rs-voice-call-secret-key-2027';

// MongoDB কানেকশন
mongoose.connect(process.env.MONGO_URI)
  .then(() => console.log('MongoDB Connected Successfully'))
  .catch((err) => console.error('MongoDB Connection Error:', err));

// ৬-সংখ্যার ইউনিক ফ্যামিলি কোড জেনারেটর
async function generateUniqueCode() {
  let code;
  let exists = true;
  while (exists) {
    code = Math.floor(100000 + Math.random() * 900000).toString();
    exists = await User.exists({ familyCode: code });
  }
  return code;
}

// অথেন্টিকেশন মিডলওয়্যার
function auth(req, res, next) {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'লগইন করুন।' });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    return res.status(401).json({ error: 'সেশন শেষ হয়েছে, আবার লগইন করুন।' });
  }
}

// ১. রেজিস্ট্রেশন
app.post('/api/auth/register', async (req, res) => {
  try {
    const { name, phone, password, avatar, cover } = req.body;
    if (!name || !phone || !password) {
      return res.status(400).json({ error: 'নাম, নাম্বার ও পাসওয়ার্ড দিতে হবে।' });
    }
    const existing = await User.findOne({ phone });
    if (existing) {
      return res.status(400).json({ error: 'এই নাম্বার দিয়ে আগেই অ্যাকাউন্ট খোলা হয়েছে।' });
    }
    const hash = await bcrypt.hash(password, 10);
    const familyCode = await generateUniqueCode();
    const user = await User.create({
      name,
      phone,
      password: hash,
      familyCode,
      avatar: avatar || '',
      cover: cover || ''
    });
    const token = jwt.sign({ id: user._id }, JWT_SECRET, { expiresIn: '30d' });
    res.json({
      token,
      user: {
        _id: user._id, name: user.name, phone: user.phone,
        familyCode: user.familyCode, avatar: user.avatar,
        cover: user.cover, bio: user.bio, privacy: user.privacy
      }
    });
  } catch (e) {
    res.status(500).json({ error: 'সার্ভারে সমস্যা হয়েছে।' });
  }
});

// ২. লগইন
app.post('/api/auth/login', async (req, res) => {
  try {
    const { phone, password } = req.body;
    const user = await User.findOne({ phone });
    if (!user) return res.status(400).json({ error: 'এই নাম্বারে কোনো অ্যাকাউন্ট পাওয়া যায়নি।' });
    const ok = await bcrypt.compare(password, user.password);
    if (!ok) return res.status(400).json({ error: 'পাসওয়ার্ড ভুল হয়েছে।' });
    const token = jwt.sign({ id: user._id }, JWT_SECRET, { expiresIn: '30d' });
    res.json({
      token,
      user: {
        _id: user._id, name: user.name, phone: user.phone,
        familyCode: user.familyCode, avatar: user.avatar,
        cover: user.cover, bio: user.bio, privacy: user.privacy
      }
    });
  } catch {
    res.status(500).json({ error: 'লগইন করা যায়নি।' });
  }
});

// ৩. নিজের প্রোফাইল ও ফ্রেন্ড লিস্ট
app.get('/api/me', auth, async (req, res) => {
  const user = await User.findById(req.user.id)
    .select('-password')
    .populate('friends', 'name phone familyCode avatar cover bio online lastSeen privacy');
  res.json(user);
});

// ৪. প্রোফাইল আপডেট (ছবি, কভার, প্রাইভেসি)
app.put('/api/me', auth, async (req, res) => {
  const { name, avatar, cover, bio, privacy } = req.body;
  const user = await User.findByIdAndUpdate(
    req.user.id,
    { $set: { name, avatar, cover, bio, privacy } },
    { new: true }
  ).select('-password');
  res.json(user);
});

// ৫. ৬-সংখ্যার কোড দিয়ে সার্চ (কঠোর ভ্যালিডেশনসহ)
app.get('/api/users/search', auth, async (req, res) => {
  const code = (req.query.code || '').trim();
  if (!/^\d{6}$/.test(code)) {
    return res.status(400).json({ error: 'আপনি ভুল কোড দিছেন, দয়া করে ভালো করে ৬ সংখ্যার কোড দেন।' });
  }
  const found = await User.findOne({ familyCode: code }).select('name phone familyCode avatar cover bio online privacy');
  if (!found || found._id.toString() === req.user.id) {
    return res.status(404).json({ error: 'কোডটা ভুল, আপনি সঠিক কোড দেন।' });
  }
  res.json(found);
});

// ৬. ফ্রেন্ড অ্যাড করা
app.post('/api/friends/add', auth, async (req, res) => {
  const { friendId } = req.body;
  await User.findByIdAndUpdate(req.user.id, { $addToSet: { friends: friendId } });
  await User.findByIdAndUpdate(friendId, { $addToSet: { friends: req.user.id } });
  const friend = await User.findById(friendId).select('name phone familyCode avatar cover bio online privacy');
  res.json(friend);
});

// ৭. মেসেজ হিস্টোরি লোড
app.get('/api/messages/:friendId', auth, async (req, res) => {
  const fid = req.params.friendId;
  const msgs = await Message.find({
    $or: [
      { from: req.user.id, to: fid },
      { from: fid, to: req.user.id }
    ]
  }).sort({ createdAt: 1 }).limit(200);
  res.json(msgs);
});

// ৮. কল লগ লোড
app.get('/api/calls', auth, async (req, res) => {
  const logs = await CallLog.find({
    $or: [{ caller: req.user.id }, { receiver: req.user.id }]
  })
    .sort({ createdAt: -1 })
    .limit(50)
    .populate('caller', 'name avatar familyCode')
    .populate('receiver', 'name avatar familyCode');
  res.json(logs);
});

// Socket.io অনলাইন ইউজার ম্যাপ
const onlineUsers = new Map();

io.on('connection', (socket) => {
  let currentUserId = null;

  socket.on('register-socket', async (userId) => {
    currentUserId = userId;
    onlineUsers.set(userId, socket.id);
    await User.findByIdAndUpdate(userId, { online: true });
    io.emit('user-status', { userId, online: true });

    // অফলাইনে থাকা মেসেজগুলো ডেলিভার্ড (২টি চিহ্ন) করে দেওয়া
    await Message.updateMany({ to: userId, status: 'sent' }, { status: 'delivered' });
  });

  // টাইপিং ইন্ডিকেটর
  socket.on('typing', ({ from, to, name }) => {
    const targetSocket = onlineUsers.get(to);
    if (targetSocket) io.to(targetSocket).emit('typing', { from, name });
  });

  // মেসেজ পাঠানো (১টি বা ২টি চিহ্ন লজিক)
  socket.on('send-message', async ({ from, to, text, image, bubbleColor }) => {
    const isReceiverOnline = onlineUsers.has(to);
    const status = isReceiverOnline ? 'delivered' : 'sent';
    const msg = await Message.create({ from, to, text, image, bubbleColor, status });
    socket.emit('message-saved', msg);
    const targetSocket = onlineUsers.get(to);
    if (targetSocket) {
      io.to(targetSocket).emit('new-message', msg);
    }
  });

  // মেসেজ সিন (৩য় ধাপ: অ্যানিমেটেড আইকন)
  socket.on('mark-seen', async ({ from, to }) => {
    await Message.updateMany({ from, to, status: { $ne: 'seen' } }, { status: 'seen' });
    const senderSocket = onlineUsers.get(from);
    if (senderSocket) {
      io.to(senderSocket).emit('messages-seen', { by: to });
    }
  });

  // WebRTC অডিও / ভিডিও / স্ক্রিন শেয়ার সিগন্যালিং
  socket.on('call-user', ({ to, fromUser, offer, callType }) => {
    const targetSocket = onlineUsers.get(to);
    if (targetSocket) {
      io.to(targetSocket).emit('incoming-call', { fromUser, offer, callType });
    } else {
      socket.emit('call-failed', { error: 'তিনি এখন অফলাইনে আছেন।' });
    }
  });

  socket.on('answer-call', ({ to, answer }) => {
    const targetSocket = onlineUsers.get(to);
    if (targetSocket) io.to(targetSocket).emit('call-answered', { answer });
  });

  socket.on('ice-candidate', ({ to, candidate }) => {
    const targetSocket = onlineUsers.get(to);
    if (targetSocket) io.to(targetSocket).emit('ice-candidate', { candidate });
  });

  socket.on('end-call', async ({ to, callerId, receiverId, callType, durationSec }) => {
    const targetSocket = onlineUsers.get(to);
    if (targetSocket) io.to(targetSocket).emit('call-ended');
    if (callerId && receiverId) {
      await CallLog.create({
        caller: callerId,
        receiver: receiverId,
        type: callType || 'audio',
        durationSec: durationSec || 0,
        status: durationSec > 0 ? 'completed' : 'missed'
      });
    }
  });

  socket.on('disconnect', async () => {
    if (currentUserId) {
      onlineUsers.delete(currentUserId);
      await User.findByIdAndUpdate(currentUserId, { online: false, lastSeen: new Date() });
      io.emit('user-status', { userId: currentUserId, online: false });
    }
  });
});

app.get('/*splat', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

server.listen(PORT, () => console.log(`RS Voice Call running on port ${PORT}`));
