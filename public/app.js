const socket = io();
const SESSION_PHONE_KEY = "rs_vc_live_phone";

let me = null;
let myGroups = [];
let activePeerPhone = null;
let activeGroupId = null;
let pc = null;
let mediaStream = null;
let incomingOfferData = null;
const perChatBg = {};

// সাউন্ড ও রিংটোন
let audioCtx = null;
let ringTimer = null;
function ensureAudio() {
  if (!audioCtx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (Ctx) audioCtx = new Ctx();
  }
  if (audioCtx && audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
}
function beep(freq = 720, dur = 0.14) {
  try {
    ensureAudio();
    if (!audioCtx) return;
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.11, audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
    o.connect(g);
    g.connect(audioCtx.destination);
    o.start();
    o.stop(audioCtx.currentTime + dur);
  } catch (_) {}
}
function notifySound() { beep(660, 0.11); setTimeout(() => beep(880, 0.14), 120); }
function startRing() {
  stopRing();
  beep(784, 0.22);
  setTimeout(() => beep(1046, 0.25), 240);
  ringTimer = setInterval(() => {
    beep(784, 0.22);
    setTimeout(() => beep(1046, 0.25), 240);
  }, 1600);
}
function stopRing() {
  if (ringTimer) { clearInterval(ringTimer); ringTimer = null; }
}

function toast(text, isErr = false) {
  const el = document.getElementById("toast");
  el.textContent = text;
  el.className = isErr ? "toast show err" : "toast show";
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove("show"), 4000);
}

// রেফারেল প্যারামিটার
const refCode = new URLSearchParams(window.location.search).get("ref");
if (refCode) {
  sessionStorage.removeItem(SESSION_PHONE_KEY);
  document.getElementById("regRef").value = refCode;
  const b = document.getElementById("refNotice");
  b.style.display = "block";
  b.textContent = `রেফারেল কোড: ${refCode} — নিজের আলাদা রেজিস্ট্রেশন করুন।`;
}

document.getElementById("showRegBtn").onclick = () => {
  document.getElementById("registerForm").style.display = "block";
  document.getElementById("loginForm").style.display = "none";
};
document.getElementById("showLoginBtn").onclick = () => {
  document.getElementById("registerForm").style.display = "none";
  document.getElementById("loginForm").style.display = "block";
};

document.getElementById("registerForm").onsubmit = async (e) => {
  e.preventDefault();
  ensureAudio();
  const res = await fetch("/api/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: document.getElementById("regName").value.trim(),
      phone: document.getElementById("regPhone").value.trim(),
      password: document.getElementById("regPass").value.trim(),
      referredBy: document.getElementById("regRef").value.trim()
    })
  });
  const data = await res.json();
  if (!res.ok) return toast(data.error || "রেজিস্ট্রেশন হয়নি।", true);
  enterApp(data.user);
};

document.getElementById("loginForm").onsubmit = async (e) => {
  e.preventDefault();
  ensureAudio();
  const res = await fetch("/api/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      phone: document.getElementById("loginPhone").value.trim(),
      password: document.getElementById("loginPass").value.trim()
    })
  });
  const data = await res.json();
  if (!res.ok) return toast(data.error || "লগইন হয়নি।", true);
  enterApp(data.user);
};

function enterApp(user) {
  me = user;
  sessionStorage.setItem(SESSION_PHONE_KEY, user.phone);
  document.getElementById("authScreen").style.display = "none";
  document.getElementById("appScreen").style.display = "block";
  socket.emit("auth:registerSocket", user.phone);
  renderAll();
}

socket.on("user:sync", (u) => { me = u; renderAll(); });
socket.on("groups:sync", (g) => { myGroups = g || []; renderRooms(); });
socket.on("system:alert", ({ type, sound, text }) => {
  if (sound === "notify") notifySound();
  toast(text, type === "error");
});

function initials(n) {
  const p = (n || "U").trim().split(/\s+/);
  return p.length > 1 ? (p[0][0] + p[1][0]).toUpperCase() : p[0].slice(0, 2).toUpperCase();
}

function renderAll() {
  if (!me) return;
  document.getElementById("meDisplayName").textContent = me.name;
  document.getElementById("meCodeText").textContent = me.code;
  document.getElementById("mePhoneText").textContent = me.phone;
  document.getElementById("meBioText").textContent = me.bio || "";
  document.getElementById("editNameInp").value = me.name;
  document.getElementById("editBioInp").value = me.bio || "";

  [document.getElementById("topProfileAv"), document.getElementById("meAvBox")].forEach((el) => {
    if (me.avatar) { el.style.backgroundImage = `url("${me.avatar}")`; el.textContent = ""; }
    else { el.style.backgroundImage = "none"; el.textContent = initials(me.name); }
  });

  document.getElementById("meCoverBox").style.backgroundImage = me.cover
    ? `url("${me.cover}")`
    : "linear-gradient(135deg, var(--purple-deep), var(--red))";

  const reqCount = (me.incomingRequests || []).length;
  const badge = document.getElementById("reqBadge");
  badge.style.display = reqCount ? "inline-block" : "none";
  badge.textContent = reqCount;

  renderChatRows();
  renderIncomingReqs();
  renderRooms();
  if (activePeerPhone) renderChatBody();
}

function renderChatRows() {
  const chatBox = document.getElementById("chatsListContainer");
  const contactBox = document.getElementById("contactsFriendsBox");
  const friends = me.friends || [];

  if (!friends.length) {
    chatBox.innerHTML = `
      <div style="padding:28px 18px; text-align:center;">
        <div style="color:var(--yellow); font-size:15px; font-weight:800; margin-bottom:6px;">এখনো কোনো চ্যাট নেই</div>
        <div style="color:var(--muted); font-size:12.5px; margin-bottom:14px;">নিচের + বাটনে চাপ দিয়ে নম্বর বা ৬-ডিজিট কোড সার্চ করে ফ্রেন্ড রিকোয়েস্ট পাঠান।</div>
        <button class="btn btn-y" style="max-width:210px;" onclick="switchPage('page-contacts')">+ ফ্রেন্ড খুঁজুন</button>
      </div>`;
    contactBox.innerHTML = `<div style="padding:12px 14px; font-size:12.5px; color:var(--muted);">কোনো ফ্রেন্ড যুক্ত হয়নি।</div>`;
    return;
  }

  const rowsHtml = friends.map((fPhone) => {
    const msgs = (me.messages && me.messages[fPhone]) || [];
    const last = msgs.length ? msgs[msgs.length - 1] : null;
    return `
      <div class="list-row" onclick="openChat('${fPhone}')">
        <div class="row-l">
          <div class="av-48">${initials(fPhone)}<span class="av-dot"></span></div>
          <div class="row-txt">
            <div class="row-title">${fPhone}</div>
            <div class="row-desc">${last ? last.text : "মেসেজ পাঠান"}</div>
          </div>
        </div>
        <div class="row-r">
          <span class="row-time">${last ? last.time : ""}</span>
          <button class="call-ico-btn" onclick="event.stopPropagation(); makeCall('${fPhone}','audio')">📞</button>
        </div>
      </div>`;
  }).join("");

  chatBox.innerHTML = rowsHtml;
  contactBox.innerHTML = rowsHtml;
}

function renderIncomingReqs() {
  const box = document.getElementById("incomingRequestsBox");
  const list = me.incomingRequests || [];
  if (!list.length) {
    box.innerHTML = `<div style="padding:12px 14px; font-size:12.5px; color:var(--muted);">কোনো নতুন ফ্রেন্ড রিকোয়েস্ট নেই।</div>`;
    return;
  }
  box.innerHTML = list.map((p) => `
    <div class="list-row">
      <div class="row-l">
        <div class="av-48">${initials(p)}</div>
        <div class="row-txt">
          <div class="row-title">${p}</div>
          <div class="row-desc">ফ্রেন্ড রিকোয়েস্ট পাঠিয়েছে</div>
        </div>
      </div>
      <div class="row-r" style="gap:6px;">
        <button class="btn btn-y" style="width:auto; padding:6px 10px; font-size:12px;" onclick="respondFriend('${p}', true)">এক্সেপ্ট</button>
        <button class="btn btn-r" style="width:auto; padding:6px 10px; font-size:12px;" onclick="respondFriend('${p}', false)">বাতিল</button>
      </div>
    </div>`).join("");
}

window.respondFriend = (requesterPhone, accept) => {
  ensureAudio();
  socket.emit("friend:decideReq", { myPhone: me.phone, requesterPhone, accept });
};

document.getElementById("searchUserBtn").onclick = async () => {
  const q = document.getElementById("searchUserInput").value.trim();
  const box = document.getElementById("searchUserResult");
  const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`);
  const data = await res.json();
  if (!res.ok) {
    box.innerHTML = `<p style="color:#fca5a5; font-size:12.5px; margin-top:8px;">❌ ${data.error}</p>`;
    return;
  }
  const u = data.user;
  let actBtn = `<button class="btn btn-y" style="width:auto; padding:6px 12px; font-size:12px;" onclick="sendFriend('${u.phone}')">অ্যাড ফ্রেন্ড</button>`;
  if (u.phone === me.phone) actBtn = `<span style="font-size:12px; color:var(--muted);">নিজের আইডি</span>`;
  else if (me.friends.includes(u.phone)) actBtn = `<span style="font-size:12px; color:var(--yellow);">✓ ফ্রেন্ড</span>`;
  else if (me.outgoingRequests.includes(u.phone)) actBtn = `<span style="font-size:12px; color:var(--muted);">পাঠানো হয়েছে</span>`;

  box.innerHTML = `
    <div class="list-row" style="border-radius:12px; background:var(--surface-2); margin-top:8px;">
      <div class="row-l">
        <div class="av-48">${initials(u.name)}</div>
        <div class="row-txt">
          <div class="row-title">${u.name}</div>
          <div class="row-desc">নম্বর: ${u.phone} • কোড: ${u.code}</div>
        </div>
      </div>
      ${actBtn}
    </div>`;
};

window.sendFriend = (targetPhone) => {
  ensureAudio();
  socket.emit("friend:sendReq", { fromPhone: me.phone, targetPhone });
};

// প্রোফাইল ও সেটিংস ড্রয়ার
function openEditDrawer(force) {
  const d = document.getElementById("editProfileDrawer");
  switchPage("page-me");
  if (force) d.classList.add("open");
  else d.classList.toggle("open");
}
document.getElementById("openEditDrawerBtn").onclick = () => openEditDrawer();
document.getElementById("settingsRow").onclick = () => openEditDrawer(true);
document.getElementById("closeEditDrawerBtn").onclick = () => document.getElementById("editProfileDrawer").classList.remove("open");

function readFileB64(inp, cb) {
  const f = inp.files && inp.files[0];
  if (!f) return cb("");
  const r = new FileReader();
  r.onload = () => cb(r.result);
  r.onerror = () => cb(null);
  r.readAsDataURL(f);
}

document.getElementById("meCoverUploadBtn").onclick = () => document.getElementById("meCoverFile").click();
document.getElementById("meCoverFile").onchange = (e) => {
  readFileB64(e.target, (cov) => {
    if (!cov) return;
    socket.emit("profile:save", { phone: me.phone, name: me.name, bio: me.bio, avatar: me.avatar, cover: cov });
  });
};

document.getElementById("saveProfileBtn").onclick = () => {
  const box = document.getElementById("profileSaveNotice");
  box.style.display = "block";
  box.style.background = "rgba(139,92,246,0.25)";
  box.style.color = "var(--yellow)";
  box.textContent = "⏳ সেভ হচ্ছে...";
  readFileB64(document.getElementById("editAvFile"), (av) => {
    readFileB64(document.getElementById("editCovFile"), (cov) => {
      socket.emit("profile:save", {
        phone: me.phone,
        name: document.getElementById("editNameInp").value,
        bio: document.getElementById("editBioInp").value,
        avatar: av || me.avatar,
        cover: cov || me.cover
      });
    });
  });
};

socket.on("profile:result", ({ ok, message, reason }) => {
  const box = document.getElementById("profileSaveNotice");
  box.style.display = "block";
  if (ok) {
    notifySound();
    box.style.background = "rgba(34,197,94,0.2)";
    box.style.color = "#bbf7d0";
    box.textContent = `✅ সেভ হইছে: ${message}`;
  } else {
    box.style.background = "rgba(239,68,68,0.25)";
    box.style.color = "#fecaca";
    box.textContent = `❌ সেভ হয় নাই: ${reason}`;
  }
});

// মেসেজ স্ট্যাটাস ও চ্যাট স্ক্রিন
function markText(s) {
  if (s === "failed") return "• (যায় নাই)";
  if (s === "sent") return "✓";
  if (s === "delivered") return "◯ ▲";
  if (s === "seen") return "◯ ▲ ✓✓";
  return "✓";
}

window.openChat = async (peerPhone) => {
  activePeerPhone = peerPhone;
  activeGroupId = null;
  document.getElementById("chatScreen").classList.add("open");
  document.getElementById("chatTopName").textContent = peerPhone;
  document.getElementById("chatTopSub").textContent = "ফ্রেন্ড চ্যাট";
  const av = document.getElementById("chatTopAv");
  av.style.backgroundImage = "none";
  av.textContent = initials(peerPhone);

  const res = await fetch(`/api/search?q=${encodeURIComponent(peerPhone)}`);
  if (res.ok) {
    const { user } = await res.json();
    document.getElementById("chatTopName").textContent = user.name;
    document.getElementById("chatTopSub").textContent = `ID: ${user.code}`;
    if (user.avatar) { av.style.backgroundImage = `url("${user.avatar}")`; av.textContent = ""; }
  }
  const bg = perChatBg[peerPhone];
  document.getElementById("chatBody").style.backgroundImage = bg ? `url("${bg}")` : "none";
  renderChatBody();
};

function renderChatBody() {
  if (!activePeerPhone || !me) return;
  const msgs = (me.messages && me.messages[activePeerPhone]) || [];
  const body = document.getElementById("chatBody");
  body.innerHTML = (msgs.length ? `<div class="date-pill">Live Chat</div>` : "") +
    msgs.map((m) => `
      <div class="msg-item ${m.from === me.phone ? "out" : "in"}">
        <div>${m.text}</div>
        <div class="msg-st">${m.time || ""} ${m.from === me.phone ? markText(m.status) : ""}</div>
      </div>`).join("");
  body.scrollTop = body.scrollHeight;
}

document.getElementById("quickEmojiBar").querySelectorAll("span").forEach((sp) => {
  sp.onclick = () => {
    const inp = document.getElementById("chatMsgInput");
    inp.value += sp.textContent;
    inp.focus();
  };
});

document.getElementById("chatSendBtn").onclick = () => {
  ensureAudio();
  const inp = document.getElementById("chatMsgInput");
  const text = inp.value.trim();
  if (!text) return;
  if (activeGroupId) {
    socket.emit("group:msg", { groupId: activeGroupId, fromPhone: me.phone, text });
    inp.value = "";
    return;
  }
  if (!activePeerPhone) return;
  const tempId = `tm_${Date.now()}`;
  if (!me.messages) me.messages = {};
  if (!me.messages[activePeerPhone]) me.messages[activePeerPhone] = [];
  me.messages[activePeerPhone].push({ id: tempId, tempId, from: me.phone, to: activePeerPhone, text, time: "", status: "sent" });
  renderChatBody();
  socket.emit("msg:send", { tempId, fromPhone: me.phone, toPhone: activePeerPhone, text });
  inp.value = "";
};

socket.on("msg:delivered", ({ peerPhone, msg }) => {
  if (!me.messages) me.messages = {};
  if (!me.messages[peerPhone]) me.messages[peerPhone] = [];
  const idx = me.messages[peerPhone].findIndex((x) => x.tempId === msg.tempId);
  if (idx >= 0) me.messages[peerPhone][idx] = msg;
  else me.messages[peerPhone].push(msg);
  if (activePeerPhone === peerPhone) renderChatBody();
  renderChatRows();
});

socket.on("msg:incoming", ({ peerPhone, msg }) => {
  if (!me.messages) me.messages = {};
  if (!me.messages[peerPhone]) me.messages[peerPhone] = [];
  me.messages[peerPhone].push(msg);
  if (activePeerPhone === peerPhone) renderChatBody();
  renderChatRows();
});

document.getElementById("chatBackBtn").onclick = () => {
  document.getElementById("chatScreen").classList.remove("open");
  activePeerPhone = null;
  activeGroupId = null;
};

function applyChatWallpaper(fileInp) {
  readFileB64(fileInp, (img) => {
    const key = activeGroupId || activePeerPhone;
    if (!img || !key) return;
    perChatBg[key] = img;
    document.getElementById("chatBody").style.backgroundImage = `url("${img}")`;
    toast("এই চ্যাটের ব্যাকগ্রাউন্ড ফটো সেট হয়েছে।");
  });
}
document.getElementById("chatWallBtn").onclick = () => document.getElementById("chatWallFile").click();
document.getElementById("chatAttachWallBtn").onclick = () => document.getElementById("chatWallFile").click();
document.getElementById("chatWallFile").onchange = (e) => applyChatWallpaper(e.target);

// রুম ও গ্রুপ
document.getElementById("createGroupBtn").onclick = () => {
  const name = document.getElementById("groupNameInput").value.trim();
  const raw = document.getElementById("groupMembersInput").value.trim();
  const memberPhones = raw ? raw.split(",").map((x) => x.trim()).filter(Boolean) : [];
  socket.emit("group:create", { ownerPhone: me.phone, name, memberPhones });
  document.getElementById("groupNameInput").value = "";
  document.getElementById("groupMembersInput").value = "";
};

function renderRooms() {
  const strip = document.getElementById("myRoomCards");
  strip.innerHTML = `<div class="room-card" onclick="document.getElementById('groupNameInput').focus()"><span style="font-size:24px;">+</span><span>Create</span></div>` +
    myGroups.map((g) => `<div class="room-card" onclick="openGroupRoom('${g.id}')"><span>🎙️</span><span>${g.name}</span></div>`).join("");

  const box = document.getElementById("activeRoomsList");
  box.innerHTML = myGroups.map((g) => `
    <div class="box-card">
      <div style="display:flex; justify-content:space-between; margin-bottom:8px;">
        <strong style="color:var(--yellow);">${g.name}</strong>
        <span style="font-size:11.5px; color:var(--muted);">সদস্য: ${g.members.length}</span>
      </div>
      <div class="grid-3">
        <button class="btn btn-p" style="padding:6px; font-size:11.5px;" onclick="openGroupRoom('${g.id}')">💬 চ্যাট</button>
        <button class="btn btn-y" style="padding:6px; font-size:11.5px;" onclick="runGroupSession('${g.id}','voice')">🎙️ ভয়েস</button>
        <button class="btn btn-r" style="padding:6px; font-size:11.5px;" onclick="runGroupSession('${g.id}','screen')">🖥️ স্ক্রিন</button>
      </div>
    </div>`).join("");
}

window.openGroupRoom = (groupId) => {
  const g = myGroups.find((x) => x.id === groupId);
  if (!g) return;
  activeGroupId = groupId;
  activePeerPhone = null;
  document.getElementById("chatScreen").classList.add("open");
  document.getElementById("chatTopName").textContent = g.name;
  document.getElementById("chatTopSub").textContent = `গ্রুপ • ${g.members.length} সদস্য`;
  document.getElementById("chatBody").innerHTML = g.messages.map((m) => `
    <div class="msg-item ${m.from === me.phone ? "out" : "in"}">
      <div style="font-size:10.5px; color:var(--yellow); font-weight:700;">${m.fromName}</div>
      <div>${m.text}</div>
    </div>`).join("");
};

socket.on("group:msgNew", ({ groupId, msg }) => {
  const g = myGroups.find((x) => x.id === groupId);
  if (g) {
    g.messages.push(msg);
    if (activeGroupId === groupId) openGroupRoom(groupId);
  }
});

window.runGroupSession = async (groupId, mode) => {
  ensureAudio();
  const g = myGroups.find((x) => x.id === groupId);
  if (!g) return;
  try {
    mediaStream = mode === "screen" && navigator.mediaDevices.getDisplayMedia
      ? await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
      : await navigator.mediaDevices.getUserMedia({ audio: true, video: mode === "video" });
    document.getElementById("localVid").srcObject = mediaStream;
    document.getElementById("callModal").classList.add("open");
    document.getElementById("callTitle").textContent = `${g.name} (${mode})`;
    document.getElementById("callStatus").textContent = "গ্রুপ সেশন চালু আছে...";
    socket.emit("group:callSignal", { groupId, fromPhone: me.phone, mode, signalType: "joined", payload: {} });
  } catch (_) {
    toast("ক্যামেরা/মাইক বা স্ক্রিন শেয়ার পারমিশন দিন।", true);
  }
};

// ১-টু-১ কল ও ভিডিও কল
async function initCallPeer(callType) {
  mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: callType === "video" });
  document.getElementById("localVid").srcObject = mediaStream;
  pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
  mediaStream.getTracks().forEach((t) => pc.addTrack(t, mediaStream));
  pc.ontrack = (ev) => { document.getElementById("remoteVid").srcObject = ev.streams[0]; };
}

window.makeCall = async (toPhone, callType) => {
  ensureAudio();
  try {
    await initCallPeer(callType);
    pc.peerPhone = toPhone;
    document.getElementById("callModal").classList.add("open");
    document.getElementById("acceptCallBtn").style.display = "none";
    document.getElementById("callTitle").textContent = `${callType === "video" ? "🎥 ভিডিও কল" : "📞 ভয়েস কল"} → ${toPhone}`;
    document.getElementById("callStatus").textContent = "রিং হচ্ছে...";
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    pc.onicecandidate = (ev) => { if (ev.candidate) socket.emit("call:ice", { toPhone, candidate: ev.candidate }); };
    socket.emit("call:start", { fromPhone: me.phone, toPhone, callType, offer });
  } catch (_) {
    toast("মাইক্রোফোন বা ক্যামেরা পারমিশন দিন।", true);
  }
};

socket.on("call:ringing", ({ fromPhone, fromName, callType, offer }) => {
  incomingOfferData = { fromPhone, callType, offer };
  startRing();
  document.getElementById("callModal").classList.add("open");
  document.getElementById("callTitle").textContent = `${fromName || fromPhone}`;
  document.getElementById("callStatus").textContent = callType === "video" ? "🎥 ইনকামিং ভিডিও কল..." : "📞 ইনকামিং ভয়েস কল...";
  document.getElementById("acceptCallBtn").style.display = "block";
});

document.getElementById("acceptCallBtn").onclick = async () => {
  if (!incomingOfferData) return;
  stopRing();
  const { fromPhone, callType, offer } = incomingOfferData;
  document.getElementById("acceptCallBtn").style.display = "none";
  await initCallPeer(callType);
  pc.peerPhone = fromPhone;
  pc.onicecandidate = (ev) => { if (ev.candidate) socket.emit("call:ice", { toPhone: fromPhone, candidate: ev.candidate }); };
  await pc.setRemoteDescription(new RTCSessionDescription(offer));
  const answer = await pc.createAnswer();
  await pc.setLocalDescription(answer);
  socket.emit("call:accept", { toPhone: fromPhone, answer });
  document.getElementById("callStatus").textContent = "কল সংযুক্ত হয়েছে";
};

socket.on("call:accepted", async ({ answer }) => {
  stopRing();
  if (pc) {
    await pc.setRemoteDescription(new RTCSessionDescription(answer));
    document.getElementById("callStatus").textContent = "কল সংযুক্ত হয়েছে";
  }
});
socket.on("call:ice", async ({ candidate }) => {
  if (pc && candidate) await pc.addIceCandidate(new RTCIceCandidate(candidate));
});
function stopCallUI() {
  stopRing();
  if (mediaStream) mediaStream.getTracks().forEach((t) => t.stop());
  if (pc) pc.close();
  mediaStream = null; pc = null; incomingOfferData = null;
  document.getElementById("callModal").classList.remove("open");
}
document.getElementById("hangupCallBtn").onclick = () => {
  if (pc && pc.peerPhone) socket.emit("call:end", { toPhone: pc.peerPhone });
  stopCallUI();
};
socket.on("call:ended", stopCallUI);

document.getElementById("chatCallAudioBtn").onclick = () => activePeerPhone && makeCall(activePeerPhone, "audio");
document.getElementById("chatCallVideoBtn").onclick = () => activePeerPhone && makeCall(activePeerPhone, "video");

// ট্যাব ও মেনু অ্যাকশন
function switchPage(pageId) {
  document.querySelectorAll(".top-tab-btn").forEach((b) => b.classList.toggle("active", b.dataset.page === pageId));
  document.querySelectorAll(".page").forEach((p) => p.classList.toggle("active", p.id === pageId));
}
document.querySelectorAll(".top-tab-btn").forEach((btn) => { btn.onclick = () => switchPage(btn.dataset.page); });
document.getElementById("topProfileAv").onclick = () => switchPage("page-me");
document.getElementById("meBackToChatBtn").onclick = () => switchPage("page-chats");
document.getElementById("dockAddBtn").onclick = () => { switchPage("page-contacts"); document.getElementById("searchUserInput").focus(); };
document.getElementById("dockSearchBtn").onclick = () => { switchPage("page-contacts"); document.getElementById("searchUserInput").focus(); };
document.getElementById("focusSearchLink").onclick = () => document.getElementById("searchUserInput").focus();
document.getElementById("newContactsRow").onclick = () => document.getElementById("searchUserInput").focus();
document.getElementById("newGroupRow").onclick = () => switchPage("page-rooms");
document.getElementById("groupsMenuRow").onclick = () => switchPage("page-rooms");
document.getElementById("voiceClubRow").onclick = () => switchPage("page-rooms");
document.getElementById("discoverBtn").onclick = () => switchPage("page-rooms");
document.getElementById("roomSearchIco").onclick = () => switchPage("page-contacts");
document.getElementById("storyAddBtn").onclick = () => openEditDrawer(true);
document.getElementById("shareRow").onclick = () => {
  const link = `${window.location.origin}/?ref=${me.code}`;
  navigator.clipboard?.writeText(link);
  notifySound();
  toast("রেফারেল লিংক কপি হয়েছে।");
};
document.getElementById("switchAccRow").onclick = () => { sessionStorage.removeItem(SESSION_PHONE_KEY); location.reload(); };
document.getElementById("logoutRow").onclick = () => { sessionStorage.removeItem(SESSION_PHONE_KEY); location.reload(); };
