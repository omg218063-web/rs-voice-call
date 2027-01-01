const socket = io();
let token = localStorage.getItem('rs_token') || '';
let me = null;
let activeFriend = null;
let bannerSender = null;
let bubbleColor = '#0284c7';
let peer = null;
let localStream = null;
let isSharingScreen = false;
let currentCallType = 'audio';
let incomingOffer = null;
let incomingCaller = null;
let callStartTime = 0;
let ringInterval = null;

// গেমের মতো নিজস্ব সাউন্ড ইঞ্জিন (Web Audio API)
const AudioCtx = window.AudioContext || window.webkitAudioContext;
let audioCtx = null;

function playSound(type) {
  try {
    if (!audioCtx) audioCtx = new AudioCtx();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    const now = audioCtx.currentTime;

    if (type === 'msg') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(780, now + 0.12);
      gain.gain.setValueAtTime(0.15, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      osc.start(now); osc.stop(now + 0.15);
    } else if (type === 'seen') {
      // WhatsApp এর মতো নয়, নিজস্ব গেম/চিম সাউন্ড
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(660, now);
      osc.frequency.setValueAtTime(990, now + 0.08);
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc.start(now); osc.stop(now + 0.23);
    } else if (type === 'ring') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(440, now);
      osc.frequency.setValueAtTime(587, now + 0.18);
      osc.frequency.setValueAtTime(440, now + 0.36);
      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
      osc.start(now); osc.stop(now + 0.56);
    }
  } catch {}
}

function startRingtone() {
  stopRingtone();
  playSound('ring');
  ringInterval = setInterval(() => playSound('ring'), 1600);
}
function stopRingtone() {
  if (ringInterval) { clearInterval(ringInterval); ringInterval = null; }
}

// উপরে ব্যানার নোটিফিকেশন দেখানো
function showTopBanner(senderUser, text) {
  bannerSender = senderUser;
  document.getElementById('bannerAvatar').src = senderUser.avatar || defaultAvatar(senderUser.name);
  document.getElementById('bannerTitle').textContent = senderUser.name;
  document.getElementById('bannerText').textContent = text;
  const b = document.getElementById('topBanner');
  b.classList.add('show');
  setTimeout(() => b.classList.remove('show'), 3800);
}
function openBannerChat() {
  document.getElementById('topBanner').classList.remove('show');
  if (bannerSender) openChat(bannerSender);
}

// ChatGPT / Gemini স্টাইলে লেখা ফুটে ওঠার এফেক্ট
function revealTextSmoothly(el, text, speed = 22) {
  el.textContent = '';
  let i = 0;
  const timer = setInterval(() => {
    el.textContent += text.charAt(i);
    i++;
    if (i >= text.length) clearInterval(timer);
  }, speed);
}

// ত্রিভুজ -> চতুর্ভুজ -> গোলভুজ -> আমব্রেলা অ্যানিমেশন
const SEEN_SHAPES = ['▲', '■', '●', '☂'];
let shapeIndex = 0;
setInterval(() => {
  shapeIndex = (shapeIndex + 1) % SEEN_SHAPES.length;
  document.querySelectorAll('.seen-anim').forEach((el) => {
    el.textContent = SEEN_SHAPES[shapeIndex];
  });
}, 900);

function defaultAvatar(name) {
  return `https://ui-avatars.com/api/?name=${encodeURIComponent(name || 'RS')}&background=1e293b&color=f5b942`;
}

function fileToBase64(file) {
  return new Promise((resolve) => {
    if (!file) return resolve('');
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.readAsDataURL(file);
  });
}

function toggleAuth(showReg) {
  document.getElementById('loginForm').style.display = showReg ? 'none' : 'block';
  document.getElementById('regForm').style.display = showReg ? 'block' : 'none';
}

async function login() {
  const phone = document.getElementById('loginPhone').value.trim();
  const password = document.getElementById('loginPass').value;
  const res = await fetch('/api/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone, password })
  });
  const data = await res.json();
  if (!res.ok) return (document.getElementById('loginErr').textContent = data.error);
  token = data.token; localStorage.setItem('rs_token', token); initApp();
}

async function register() {
  const name = document.getElementById('regName').value.trim();
  const phone = document.getElementById('regPhone').value.trim();
  const password = document.getElementById('regPass').value;
  const avatar = await fileToBase64(document.getElementById('regAvatar').files[0]);
  const cover = await fileToBase64(document.getElementById('regCover').files[0]);
  const res = await fetch('/api/auth/register', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, phone, password, avatar, cover })
  });
  const data = await res.json();
  if (!res.ok) return (document.getElementById('regErr').textContent = data.error);
  token = data.token; localStorage.setItem('rs_token', token); initApp();
}

function logout() { localStorage.removeItem('rs_token'); location.reload(); }

async function initApp() {
  if (!token) return;
  if ('Notification' in window && Notification.permission === 'default') {
    Notification.requestPermission();
  }
  const res = await fetch('/api/me', { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) return logout();
  me = await res.json();

  document.getElementById('authScreen').classList.remove('active');
  document.getElementById('mainScreen').classList.add('active');
  document.getElementById('myCodeBadge').textContent = me.familyCode;
  document.getElementById('myProfileName').textContent = me.name;
  document.getElementById('myProfileCode').textContent = me.familyCode;
  document.getElementById('myProfilePhone').textContent = me.phone;
  document.getElementById('myAvatarImg').src = me.avatar || defaultAvatar(me.name);
  if (me.cover) document.getElementById('myCoverBox').style.backgroundImage = `url('${me.cover}')`;

  renderFriends(me.friends || []);
  socket.emit('register-socket', me._id);
}

function switchTab(id, btn) {
  ['tabChats', 'tabSearch', 'tabCalls', 'tabProfile'].forEach((t) => {
    document.getElementById(t).style.display = t === id ? 'block' : 'none';
  });
  document.querySelectorAll('.nav-btn').forEach((b) => b.classList.remove('active'));
  btn.classList.add('active');
  if (id === 'tabCalls') loadCalls();
}

function renderFriends(friends) {
  const el = document.getElementById('friendList');
  if (!friends.length) {
    el.innerHTML = '<div style="text-align:center;color:#94a3b8;padding:30px;">কোড সার্চ করে ফ্যামিলি মেম্বার অ্যাড করুন।</div>';
    return;
  }
  el.innerHTML = friends.map((f) => `
    <div class="card" onclick='openChat(${JSON.stringify(f)})'>
      <img class="avatar" src="${f.avatar || defaultAvatar(f.name)}" alt="" />
      <div class="card-info">
        <div class="card-name">${f.name} <span class="online-dot ${f.online ? '' : 'offline-dot'}"></span></div>
        <div class="card-sub">কোড: ${f.familyCode} • ${f.online ? 'অনলাইনে আছেন' : 'অফলাইন'}</div>
      </div>
      <div style="font-size:18px;">💬</div>
    </div>
  `).join('');
}

async function searchByCode() {
  const code = document.getElementById('searchCodeInput').value.trim();
  const errEl = document.getElementById('searchErr');
  const resEl = document.getElementById('searchResult');
  errEl.textContent = ''; resEl.innerHTML = '';

  if (!/^\d{6}$/.test(code)) {
    errEl.textContent = 'আপনি ভুল কোড দিছেন, দয়া করে ভালো করে ৬ সংখ্যার কোড দেন।';
    return;
  }
  const res = await fetch(`/api/users/search?code=${code}`, { headers: { Authorization: `Bearer ${token}` } });
  const data = await res.json();
  if (!res.ok) { errEl.textContent = data.error; return; }

  resEl.innerHTML = `
    <div class="card">
      <img class="avatar" src="${data.avatar || defaultAvatar(data.name)}" />
      <div class="card-info">
        <div class="card-name">${data.name}</div>
        <div class="card-sub">কোড: ${data.familyCode}</div>
      </div>
      <button class="btn-blue" onclick="addFriend('${data._id}')">অ্যাড করুন</button>
    </div>
  `;
}

async function addFriend(friendId) {
  await fetch('/api/friends/add', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ friendId })
  });
  initApp();
  alert('ফ্যামিলি মেম্বার অ্যাড হয়েছে!');
}

async function openChat(friend) {
  activeFriend = friend;
  document.getElementById('mainScreen').classList.remove('active');
  document.getElementById('chatScreen').classList.add('active');
  document.getElementById('chatFriendName').textContent = friend.name;
  document.getElementById('chatFriendAvatar').src = friend.avatar || defaultAvatar(friend.name);
  document.getElementById('chatFriendStatus').textContent = friend.online ? 'অনলাইনে আছেন' : 'অফলাইন';
  document.getElementById('typingIndicator').textContent = '';

  const res = await fetch(`/api/messages/${friend._id}`, { headers: { Authorization: `Bearer ${token}` } });
  const msgs = await res.json();
  const box = document.getElementById('chatMessages');
  box.innerHTML = '';
  msgs.forEach((m) => renderMessage(m, false));
  socket.emit('mark-seen', { from: friend._id, to: me._id });
}

function closeChat() {
  activeFriend = null;
  document.getElementById('chatScreen').classList.remove('active');
  document.getElementById('mainScreen').classList.add('active');
}

function notifyTyping() {
  if (activeFriend) socket.emit('typing', { from: me._id, to: activeFriend._id, name: me.name });
}

socket.on('typing', ({ from, name }) => {
  if (activeFriend && activeFriend._id === from) {
    const ind = document.getElementById('typingIndicator');
    ind.textContent = `${name} মেসেজ লিখতেছে •••`;
    clearTimeout(ind._t);
    ind._t = setTimeout(() => { ind.textContent = ''; }, 1500);
  }
});

function getStatusHtml(status) {
  if (status === 'seen') return `<span class="seen-anim">${SEEN_SHAPES[shapeIndex]}</span>`;
  if (status === 'delivered') return `<span>✓✓</span>`;
  return `<span>✓</span>`;
}

function renderMessage(m, animateText = true) {
  const isMe = m.from === me._id;
  const avatarSrc = isMe ? (me.avatar || defaultAvatar(me.name)) : (activeFriend?.avatar || defaultAvatar(activeFriend?.name));
  const row = document.createElement('div');
  row.className = `msg-row ${isMe ? 'me' : ''}`;
  row.dataset.id = m._id;
  row.innerHTML = `
    <img class="avatar-sm" src="${avatarSrc}" alt="" />
    <div class="bubble ${isMe ? 'me' : 'other'}" style="${isMe ? `background:${m.bubbleColor || '#0284c7'}` : ''}">
      <div class="msg-body"></div>
      ${isMe ? `<div class="msg-meta" data-status>${getStatusHtml(m.status)}</div>` : ''}
    </div>
  `;
  const box = document.getElementById('chatMessages');
  box.appendChild(row);
  const bodyEl = row.querySelector('.msg-body');
  if (animateText && !isMe) {
    revealTextSmoothly(bodyEl, m.text, 22);
  } else {
    bodyEl.textContent = m.text;
  }
  box.scrollTop = box.scrollHeight;
}

function sendMessage() {
  const input = document.getElementById('msgInput');
  const text = input.value.trim();
  if (!text || !activeFriend) return;
  playSound('msg');
  socket.emit('send-message', { from: me._id, to: activeFriend._id, text, bubbleColor });
  input.value = '';
}

socket.on('message-saved', (m) => {
  if (activeFriend && m.to === activeFriend._id) renderMessage(m, false);
});

socket.on('new-message', (m) => {
  playSound('msg');
  const sender = (me?.friends || []).find((f) => f._id === m.from) || { _id: m.from, name: 'Family Member', avatar: '' };

  if (activeFriend && m.from === activeFriend._id) {
    renderMessage(m, true);
    socket.emit('mark-seen', { from: activeFriend._id, to: me._id });
  } else {
    showTopBanner(sender, m.text);
    if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
      new Notification(`RS Voice Call • ${sender.name}`, { body: m.text });
    }
  }
});

socket.on('messages-seen', ({ by }) => {
  playSound('seen');
  if (activeFriend && by === activeFriend._id) {
    document.querySelectorAll('.msg-row.me [data-status]').forEach((el) => {
      el.innerHTML = getStatusHtml('seen');
    });
  }
});

async function loadCalls() {
  const res = await fetch('/api/calls', { headers: { Authorization: `Bearer ${token}` } });
  const logs = await res.json();
  document.getElementById('callLogList').innerHTML = logs.map((l) => {
    const other = l.caller._id === me._id ? l.receiver : l.caller;
    return `
      <div class="card">
        <img class="avatar" src="${other.avatar || defaultAvatar(other.name)}" />
        <div class="card-info">
          <div class="card-name">${other.name}</div>
          <div class="card-sub">${l.type.toUpperCase()} কল • ${l.durationSec} সেকেন্ড</div>
        </div>
      </div>
    `;
  }).join('') || '<div style="text-align:center;color:#94a3b8;padding:30px;">কোনো কল হিস্টোরি নেই।</div>';
}

// WebRTC অডিও, ভিডিও ও স্ক্রিন শেয়ার
const rtcConfig = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };

async function startCall(type) {
  if (!activeFriend) return;
  currentCallType = type;
  showCallOverlay(activeFriend, 'কলিং...');
  document.getElementById('videoBox').style.display = type === 'video' ? 'block' : 'none';

  localStream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true },
    video: type === 'video' ? { width: 320, height: 240, frameRate: 15 } : false
  });
  document.getElementById('localVideo').srcObject = localStream;

  peer = new RTCPeerConnection(rtcConfig);
  localStream.getTracks().forEach((t) => peer.addTrack(t, localStream));
  peer.ontrack = (e) => { document.getElementById('remoteVideo').srcObject = e.streams[0]; };
  peer.onicecandidate = (e) => {
    if (e.candidate) socket.emit('ice-candidate', { to: activeFriend._id, candidate: e.candidate });
  };

  const offer = await peer.createOffer();
  await peer.setLocalDescription(offer);
  socket.emit('call-user', {
    to: activeFriend._id,
    fromUser: { _id: me._id, name: me.name, avatar: me.avatar },
    offer, callType: type
  });
}

socket.on('incoming-call', ({ fromUser, offer, callType }) => {
  incomingCaller = fromUser;
  incomingOffer = offer;
  currentCallType = callType;
  startRingtone();
  showCallOverlay(fromUser, `${callType === 'video' ? 'ভিডিও' : 'অডিও'} কল আসছে...`);
  document.getElementById('btnAnswer').style.display = 'inline-block';
});

async function answerIncomingCall() {
  stopRingtone();
  document.getElementById('btnAnswer').style.display = 'none';
  document.getElementById('callStatus').textContent = 'সংযুক্ত হয়েছে';
  document.getElementById('videoBox').style.display = currentCallType === 'video' ? 'block' : 'none';
  callStartTime = Date.now();

  localStream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true },
    video: currentCallType === 'video' ? { width: 320, height: 240, frameRate: 15 } : false
  });
  document.getElementById('localVideo').srcObject = localStream;

  peer = new RTCPeerConnection(rtcConfig);
  localStream.getTracks().forEach((t) => peer.addTrack(t, localStream));
  peer.ontrack = (e) => { document.getElementById('remoteVideo').srcObject = e.streams[0]; };
  peer.onicecandidate = (e) => {
    if (e.candidate) socket.emit('ice-candidate', { to: incomingCaller._id, candidate: e.candidate });
  };

  await peer.setRemoteDescription(new RTCSessionDescription(incomingOffer));
  const answer = await peer.createAnswer();
  await peer.setLocalDescription(answer);
  socket.emit('answer-call', { to: incomingCaller._id, answer });
}

socket.on('call-answered', async ({ answer }) => {
  callStartTime = Date.now();
  document.getElementById('callStatus').textContent = 'সংযুক্ত হয়েছে';
  await peer.setRemoteDescription(new RTCSessionDescription(answer));
});

socket.on('ice-candidate', async ({ candidate }) => {
  if (peer) await peer.addIceCandidate(new RTCIceCandidate(candidate));
});

async function toggleScreenShare() {
  if (!peer) return;
  if (!isSharingScreen) {
    try {
      const screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      const screenTrack = screenStream.getVideoTracks()[0];
      document.getElementById('videoBox').style.display = 'block';
      const sender = peer.getSenders().find((s) => s.track && s.track.kind === 'video');
      if (sender) sender.replaceTrack(screenTrack);
      else peer.addTrack(screenTrack, screenStream);
      isSharingScreen = true;
      document.getElementById('btnScreenShare').textContent = '⏹ শেয়ার বন্ধ';
      screenTrack.onended = () => toggleScreenShare();
    } catch {
      alert('স্ক্রিন শেয়ার চালু করা যায়নি।');
    }
  } else {
    isSharingScreen = false;
    document.getElementById('btnScreenShare').textContent = '🖥 স্ক্রিন শেয়ার';
  }
}

function showCallOverlay(user, status) {
  document.getElementById('callAvatar').src = user.avatar || defaultAvatar(user.name);
  document.getElementById('callName').textContent = user.name;
  document.getElementById('callStatus').textContent = status;
  document.getElementById('callOverlay').classList.add('active');
}

function endCall() {
  stopRingtone();
  const durationSec = callStartTime ? Math.floor((Date.now() - callStartTime) / 1000) : 0;
  const targetId = activeFriend?._id || incomingCaller?._id;
  if (targetId) {
    socket.emit('end-call', {
      to: targetId, callerId: me._id, receiverId: targetId,
      callType: currentCallType, durationSec
    });
  }
  cleanupCall();
}

socket.on('call-ended', cleanupCall);

function cleanupCall() {
  stopRingtone();
  if (peer) { peer.close(); peer = null; }
  if (localStream) { localStream.getTracks().forEach((t) => t.stop()); localStream = null; }
  callStartTime = 0; isSharingScreen = false;
  document.getElementById('callOverlay').classList.remove('active');
  document.getElementById('btnAnswer').style.display = 'none';
}

initApp();
