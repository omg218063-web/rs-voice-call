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

// Web Audio সাউন্ড ও রিংটোন (নোটিফিকেশন ও ইনকামিং কলের জন্য)
let audioCtx = null;
let ringInterval = null;

function ensureAudioCtx() {
  if (!audioCtx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (Ctx) audioCtx = new Ctx();
  }
  if (audioCtx && audioCtx.state === "suspended") {
    audioCtx.resume().catch(() => {});
  }
}

function playTone(freq = 740, duration = 0.18, type = "sine") {
  try {
    ensureAudioCtx();
    if (!audioCtx) return;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
    gain.gain.setValueAtTime(0.12, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + duration);
  } catch (_) {}
}

function playNotifySound() {
  playTone(660, 0.12, "triangle");
  setTimeout(() => playTone(880, 0.16, "triangle"), 130);
}

function startRingtone() {
  stopRingtone();
  playTone(784, 0.22, "sine");
  setTimeout(() => playTone(1046, 0.25, "sine"), 240);
  ringInterval = setInterval(() => {
    playTone(784, 0.22, "sine");
    setTimeout(() => playTone(1046, 0.25, "sine"), 240);
  }, 1600);
}

function stopRingtone() {
  if (ringInterval) {
    clearInterval(ringInterval);
    ringInterval = null;
  }
}

function showToast(text, isError = false) {
  const bar = document.getElementById("toastBar");
  bar.textContent = text;
  bar.className = isError ? "toast-bar open err" : "toast-bar open";
  clearTimeout(bar._timer);
  bar._timer = setTimeout(() => bar.classList.remove("open"), 4200);
}

// রেফারেল প্যারামিটার
const params = new URLSearchParams(window.location.search);
const refCode = params.get("ref");
if (refCode) {
  sessionStorage.removeItem(SESSION_PHONE_KEY);
  document.getElementById("regRef").value = refCode;
  const box = document.getElementById("refInfoBox");
  box.style.display = "block";
  box.textContent = `রেফারেল কোড: ${refCode} — নিজের আলাদা রেজিস্ট্রেশন সম্পন্ন করুন।`;
}

document.getElementById("tabRegBtn").onclick = () => {
  document.getElementById("registerForm").style.display = "block";
  document.getElementById("loginForm").style.display = "none";
};
document.getElementById("tabLoginBtn").onclick = () => {
  document.getElementById("registerForm").style.display = "none";
  document.getElementById("loginForm").style.display = "block";
};

document.getElementById("registerForm").onsubmit = async (e) => {
  e.preventDefault();
  ensureAudioCtx();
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
  if (!res.ok) {
    showToast(data.error || "রেজিস্ট্রেশন ব্যর্থ হয়েছে।", true);
    return;
  }
  activateUser(data.user);
};

document.getElementById("loginForm").onsubmit = async (e) => {
  e.preventDefault();
  ensureAudioCtx();
  const res = await fetch("/api/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      phone: document.getElementById("loginPhone").value.trim(),
      password: document.getElementById("loginPass").value.trim()
    })
  });
  const data = await res.json();
  if (!res.ok) {
    showToast(data.error || "লগইন ব্যর্থ হয়েছে।", true);
    return;
  }
  activateUser(data.user);
};

function activateUser(userObj) {
  me = userObj;
  sessionStorage.setItem(SESSION_PHONE_KEY, userObj.phone);
  document.getElementById("authView").style.display = "none";
  document.getElementById("appView").style.display = "block";
  socket.emit("auth:registerSocket", userObj.phone);
  renderAll();
}

socket.on("user:sync", (u) => {
  me = u;
  renderAll();
});

socket.on("groups:sync", (grpList) => {
  myGroups = grpList || [];
  renderGroups();
});

socket.on("system:alert", ({ type, sound, text }) => {
  if (sound === "notify") playNotifySound();
  showToast(text, type === "error");
});

function initials(name) {
  const parts = (name || "U").trim().split(/\s+/);
  return parts.length > 1 ? (parts[0][0] + parts[1][0]).toUpperCase() : parts[0].slice(0, 2).toUpperCase();
}

function renderAll() {
  if (!me) return;
  document.getElementById("hdrName").textContent = me.name;
  document.getElementById("hdrPhone").textContent = me.phone;
  document.getElementById("hdrCode").textContent = me.code;

  document.getElementById("profNameView").textContent = me.name;
  document.getElementById("profPhoneView").textContent = me.phone;
  document.getElementById("profCodeView").textContent = me.code;
  document.getElementById("profBioView").textContent = me.bio || "বায়ো যুক্ত করা হয়নি।";
  document.getElementById("refLinkText").textContent = `${window.location.origin}/?ref=${me.code}`;

  document.getElementById("setNameInput").value = me.name;
  document.getElementById("setBioInput").value = me.bio || "";

  const hdrAv = document.getElementById("hdrAv");
  const profAv = document.getElementById("profAvPreview");
  [hdrAv, profAv].forEach((el) => {
    if (me.avatar) {
      el.style.backgroundImage = `url("${me.avatar}")`;
      el.textContent = "";
    } else {
      el.style.backgroundImage = "none";
      el.textContent = initials(me.name);
    }
  });

  document.getElementById("coverPreview").style.backgroundImage = me.cover
    ? `url("${me.cover}")`
    : "linear-gradient(135deg,var(--purple-deep),var(--red))";

  renderFriends();
  renderIncomingRequests();
  renderGroups();
  if (activePeerPhone) renderPeerChat();
}

// প্রোফাইল ও কভার সেভ (প্রসেসিং + সাক্সেস/এরর ফিডব্যাক)
function fileToBase64(inputEl, cb) {
  const file = inputEl.files && inputEl.files[0];
  if (!file) return cb("");
  const reader = new FileReader();
  reader.onload = () => cb(reader.result);
  reader.onerror = () => cb(null);
  reader.readAsDataURL(file);
}

document.getElementById("saveProfileBtn").onclick = () => {
  ensureAudioCtx();
  const statusBox = document.getElementById("saveStatusBox");
  const nameVal = document.getElementById("setNameInput").value;
  const bioVal = document.getElementById("setBioInput").value;

  statusBox.style.display = "block";
  statusBox.style.background = "rgba(139,92,246,0.25)";
  statusBox.style.border = "1px solid var(--yellow)";
  statusBox.style.color = "var(--yellow)";
  statusBox.textContent = "⏳ প্রোফাইল ও ছবি সেভ হচ্ছে... অনুগ্রহ করে অপেক্ষা করুন।";

  fileToBase64(document.getElementById("setAvatarInput"), (avData) => {
    if (avData === null) {
      statusBox.style.background = "rgba(239,68,68,0.25)";
      statusBox.style.border = "1px solid var(--red)";
      statusBox.style.color = "#fecaca";
      statusBox.textContent = "❌ সেভ হয় নাই: প্রোফাইল ছবি পড়া যায়নি। অন্য একটি ইমেজ ফাইল দিয়ে চেষ্টা করুন।";
      return;
    }
    fileToBase64(document.getElementById("setCoverInput"), (covData) => {
      if (covData === null) {
        statusBox.style.background = "rgba(239,68,68,0.25)";
        statusBox.style.border = "1px solid var(--red)";
        statusBox.style.color = "#fecaca";
        statusBox.textContent = "❌ সেভ হয় নাই: কভার ছবি পড়া যায়নি। অন্য একটি কভার ফাইল দিয়ে চেষ্টা করুন।";
        return;
      }
      socket.emit("profile:save", {
        phone: me.phone,
        name: nameVal,
        bio: bioVal,
        avatar: avData || me.avatar,
        cover: covData || me.cover
      });
    });
  });
};

socket.on("profile:result", ({ ok, message, reason }) => {
  const statusBox = document.getElementById("saveStatusBox");
  statusBox.style.display = "block";
  if (ok) {
    playNotifySound();
    statusBox.style.background = "rgba(34,197,94,0.2)";
    statusBox.style.border = "1px solid var(--green)";
    statusBox.style.color = "#bbf7d0";
    statusBox.textContent = `✅ সেভ হইছে: ${message}`;
  } else {
    showToast(reason || "সেভ হয় নাই।", true);
    statusBox.style.background = "rgba(239,68,68,0.25)";
    statusBox.style.border = "1px solid var(--red)";
    statusBox.style.color = "#fecaca";
    statusBox.textContent = `❌ সেভ হয় নাই — কারণ: ${reason}`;
  }
});

// সার্চ ও ফ্রেন্ড রিকোয়েস্ট
document.getElementById("searchBtn").onclick = async () => {
  const q = document.getElementById("searchInput").value.trim();
  const box = document.getElementById("searchResultBox");
  const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`);
  const data = await res.json();
  if (!res.ok) {
    box.innerHTML = `<p style="color:#fca5a5; font-size:12.5px;">❌ ${data.error}</p>`;
    return;
  }
  const target = data.user;
  const alreadyFriend = me.friends.includes(target.phone);
  const sentReq = me.outgoingRequests.includes(target.phone);

  let btnHtml = `<button class="btn btn-y" style="width:auto; padding:6px 12px; font-size:12px;" onclick="sendReq('${target.phone}')">অ্যাড ফ্রেন্ড</button>`;
  if (target.phone === me.phone) btnHtml = `<span style="font-size:12px; color:var(--muted);">নিজের আইডি</span>`;
  else if (alreadyFriend) btnHtml = `<span style="font-size:12px; color:var(--yellow);">✓ ফ্রেন্ড</span>`;
  else if (sentReq) btnHtml = `<span style="font-size:12px; color:var(--muted);">রিকোয়েস্ট পাঠানো হয়েছে</span>`;

  box.innerHTML = `
    <div class="row-card">
      <div class="flex-c">
        <div class="av">${initials(target.name)}</div>
        <div>
          <strong>${target.name}</strong>
          <div style="font-size:12px; color:var(--muted);">নম্বর: ${target.phone} • কোড: ${target.code}</div>
        </div>
      </div>
      ${btnHtml}
    </div>
  `;
};

window.sendReq = function (targetPhone) {
  ensureAudioCtx();
  socket.emit("friend:sendReq", { fromPhone: me.phone, targetPhone });
};

function renderIncomingRequests() {
  const box = document.getElementById("incomingListBox");
  const list = me.incomingRequests || [];
  if (!list.length) {
    box.innerHTML = `<p style="font-size:12.5px; color:var(--muted);">কোনো ফ্রেন্ড রিকোয়েস্ট নেই।</p>`;
    return;
  }
  box.innerHTML = list.map((reqPhone) => `
    <div class="row-card">
      <div>
        <strong>নম্বর: ${reqPhone}</strong>
        <div style="font-size:11.5px; color:var(--muted);">ফ্রেন্ড রিকোয়েস্ট পাঠিয়েছে</div>
      </div>
      <div class="flex-c" style="gap:6px;">
        <button class="btn btn-y" style="width:auto; padding:5px 10px; font-size:12px;" onclick="decideReq('${reqPhone}', true)">এক্সেপ্ট</button>
        <button class="btn btn-r" style="width:auto; padding:5px 10px; font-size:12px;" onclick="decideReq('${reqPhone}', false)">বাতিল</button>
      </div>
    </div>
  `).join("");
}

window.decideReq = function (requesterPhone, accept) {
  ensureAudioCtx();
  socket.emit("friend:decideReq", { myPhone: me.phone, requesterPhone, accept });
};

function renderFriends() {
  const box = document.getElementById("friendListBox");
  const list = me.friends || [];
  if (!list.length) {
    box.innerHTML = `<p style="font-size:12.5px; color:var(--muted);">এখনো কোনো ফ্রেন্ড নেই। 'ফ্রেন্ড' ট্যাব থেকে নম্বর বা কোড দিয়ে রিকোয়েস্ট পাঠিয়ে এক্সেপ্ট করান।</p>`;
    return;
  }
  box.innerHTML = list.map((fPhone) => `
    <div class="row-card">
      <div class="flex-c" onclick="openChatWith('${fPhone}')" style="cursor:pointer;">
        <div class="av">${initials(fPhone)}</div>
        <div>
          <strong>${fPhone}</strong>
          <div style="font-size:11.5px; color:var(--yellow);">মেসেজ করতে চাপুন</div>
        </div>
      </div>
      <div class="flex-c" style="gap:6px;">
        <button class="btn btn-y" style="width:auto; padding:5px 9px; font-size:12px;" onclick="initiateCall('${fPhone}', 'audio')">📞</button>
        <button class="btn btn-p" style="width:auto; padding:5px 9px; font-size:12px;" onclick="initiateCall('${fPhone}', 'video')">🎥</button>
      </div>
    </div>
  `).join("");
}

// মেসেঞ্জার চ্যাট + ডেলিভারি ও সিন চিহ্ন
function statusSymbol(status) {
  if (status === "failed") return "• (যায় নাই)";
  if (status === "sent") return "✓ (সেন্ট, দেখে নাই)";
  if (status === "delivered") return "◯ ▲ (সেন্ট, দেখে নাই)";
  if (status === "seen") return "◯ ▲ ✓✓ (সিন)";
  return "✓";
}

window.openChatWith = async function (peerPhone) {
  activePeerPhone = peerPhone;
  activeGroupId = null;
  document.getElementById("chatBox").classList.add("open");
  document.getElementById("chatPeerName").textContent = peerPhone;
  document.getElementById("chatPeerSub").textContent = "ফ্রেন্ড চ্যাট • প্রোফাইলে ক্লিক করুন";

  const av = document.getElementById("chatPeerAv");
  av.style.backgroundImage = "none";
  av.textContent = initials(peerPhone);

  const res = await fetch(`/api/search?q=${encodeURIComponent(peerPhone)}`);
  if (res.ok) {
    const { user } = await res.json();
    document.getElementById("chatPeerName").textContent = user.name;
    document.getElementById("chatPeerSub").textContent = `নম্বর: ${user.phone} • কোড: ${user.code}`;
    if (user.avatar) {
      av.style.backgroundImage = `url("${user.avatar}")`;
      av.textContent = "";
    }
  }

  const bg = perChatBg[peerPhone];
  document.getElementById("chatMsgs").style.backgroundImage = bg ? `url("${bg}")` : "none";
  renderPeerChat();

  const incomingIds = ((me.messages && me.messages[peerPhone]) || [])
    .filter((m) => m.from === peerPhone && m.status !== "seen")
    .map((m) => m.id);
  if (incomingIds.length) {
    socket.emit("msg:seen", { myPhone: me.phone, peerPhone, msgIds: incomingIds });
  }
};

function renderPeerChat() {
  if (!activePeerPhone || !me) return;
  const msgs = (me.messages && me.messages[activePeerPhone]) || [];
  const box = document.getElementById("chatMsgs");
  box.innerHTML = msgs.length
    ? msgs.map((m) => {
      const isMine = m.from === me.phone;
      return `
        <div class="m-row ${isMine ? "me" : "other"}">
          <div>${m.text}</div>
          <div class="m-meta">
            <span>${m.time || ""}</span>
            ${isMine ? `<span>${statusSymbol(m.status)}</span>` : ""}
          </div>
        </div>
      `;
    }).join("")
    : `<div style="text-align:center; font-size:12px; color:var(--muted); margin:auto;">মেসেজ পাঠিয়ে চ্যাট শুরু করুন</div>`;
  box.scrollTop = box.scrollHeight;
}

document.getElementById("sendMsgBtn").onclick = () => {
  ensureAudioCtx();
  const inp = document.getElementById("chatInput");
  const text = inp.value.trim();
  if (!text) return;

  if (activeGroupId) {
    socket.emit("group:msg", { groupId: activeGroupId, fromPhone: me.phone, text });
    inp.value = "";
    return;
  }

  if (!activePeerPhone) {
    showToast("আগে ফ্রেন্ড লিস্ট থেকে কোনো ফ্রেন্ডের চ্যাট খুলুন।", true);
    return;
  }

  const tempId = `tmp_${Date.now()}`;
  if (!me.messages) me.messages = {};
  if (!me.messages[activePeerPhone]) me.messages[activePeerPhone] = [];
  me.messages[activePeerPhone].push({
    id: tempId,
    tempId,
    from: me.phone,
    to: activePeerPhone,
    text,
    time: new Date().toLocaleTimeString("bn-BD", { hour: "2-digit", minute: "2-digit" }),
    status: "sent"
  });
  renderPeerChat();
  socket.emit("msg:send", { tempId, fromPhone: me.phone, toPhone: activePeerPhone, text });
  inp.value = "";
};

socket.on("msg:delivered", ({ peerPhone, msg }) => {
  if (!me.messages) me.messages = {};
  if (!me.messages[peerPhone]) me.messages[peerPhone] = [];
  const idx = me.messages[peerPhone].findIndex((x) => x.tempId && x.tempId === msg.tempId);
  if (idx >= 0) me.messages[peerPhone][idx] = msg;
  else me.messages[peerPhone].push(msg);
  if (activePeerPhone === peerPhone) renderPeerChat();
});

socket.on("msg:incoming", ({ peerPhone, msg }) => {
  if (!me.messages) me.messages = {};
  if (!me.messages[peerPhone]) me.messages[peerPhone] = [];
  me.messages[peerPhone].push(msg);
  if (activePeerPhone === peerPhone) {
    renderPeerChat();
    socket.emit("msg:seen", { myPhone: me.phone, peerPhone, msgIds: [msg.id] });
  }
});

socket.on("msg:seenUpdate", ({ peerPhone, msgIds }) => {
  const list = (me.messages && me.messages[peerPhone]) || [];
  list.forEach((m) => {
    if (!msgIds || msgIds.includes(m.id)) m.status = "seen";
  });
  if (activePeerPhone === peerPhone) renderPeerChat();
});

socket.on("msg:status", ({ tempId, toPhone, status, reason }) => {
  const list = (me.messages && me.messages[toPhone]) || [];
  const item = list.find((m) => m.tempId === tempId);
  if (item) item.status = status;
  if (activePeerPhone === toPhone) renderPeerChat();
  if (reason) showToast(reason, true);
});

// শুধু ওই চ্যাটের ব্যাকগ্রাউন্ড ছবি
document.getElementById("chatBgBtn").onclick = () => document.getElementById("chatBgInput").click();
document.getElementById("chatBgInput").onchange = (e) => {
  const f = e.target.files && e.target.files[0];
  if (!f) return;
  const r = new FileReader();
  r.onload = () => {
    const key = activeGroupId || activePeerPhone;
    if (!key) return;
    perChatBg[key] = r.result;
    document.getElementById("chatMsgs").style.backgroundImage = `url("${r.result}")`;
    showToast("এই চ্যাটের ব্যাকগ্রাউন্ড ফটো সেট হয়েছে।");
  };
  r.readAsDataURL(f);
};

document.getElementById("chatPeerInfoBtn").onclick = async () => {
  if (!activePeerPhone) return;
  const res = await fetch(`/api/search?q=${encodeURIComponent(activePeerPhone)}`);
  if (res.ok) {
    const { user } = await res.json();
    alert(`নাম: ${user.name}\nনম্বর: ${user.phone}\nকোড: ${user.code}\nবায়ো: ${user.bio || "-"}`);
  }
};

document.getElementById("closeChatBtn").onclick = () => {
  document.getElementById("chatBox").classList.remove("open");
  activePeerPhone = null;
  activeGroupId = null;
};

// গ্রুপ তৈরি, গ্রুপ চ্যাট ও গ্রুপ কল/ভয়েস/স্ক্রিন শেয়ার
document.getElementById("createGroupBtn").onclick = () => {
  ensureAudioCtx();
  const gName = document.getElementById("newGroupName").value.trim();
  const rawMembers = document.getElementById("newGroupMembers").value.trim();
  const memberPhones = rawMembers ? rawMembers.split(",").map((x) => x.trim()).filter(Boolean) : [];
  socket.emit("group:create", { ownerPhone: me.phone, name: gName, memberPhones });
  document.getElementById("newGroupName").value = "";
  document.getElementById("newGroupMembers").value = "";
};

function renderGroups() {
  const box = document.getElementById("groupsListBox");
  if (!myGroups.length) {
    box.innerHTML = `<p style="font-size:12.5px; color:var(--muted);">কোনো গ্রুপ নেই। ওপরে নাম লিখে নতুন গ্রুপ তৈরি করুন।</p>`;
    return;
  }
  box.innerHTML = myGroups.map((g) => `
    <div class="row-card" style="flex-direction:column; align-items:stretch; gap:8px;">
      <div style="display:flex; justify-content:space-between; align-items:center;">
        <strong style="color:var(--yellow);">${g.name}</strong>
        <span style="font-size:11.5px; color:var(--muted);">সদস্য: ${g.members.length} জন</span>
      </div>
      <div class="grid-3">
        <button class="btn btn-p" style="padding:6px; font-size:11.5px;" onclick="openGroupChat('${g.id}')">💬 চ্যাট</button>
        <button class="btn btn-y" style="padding:6px; font-size:11.5px;" onclick="startGroupMode('${g.id}', 'voice')">🎙️ ভয়েস/কল</button>
        <button class="btn btn-r" style="padding:6px; font-size:11.5px;" onclick="startGroupMode('${g.id}', 'screen')">🖥️ স্ক্রিন শেয়ার</button>
      </div>
    </div>
  `).join("");
}

window.openGroupChat = function (groupId) {
  const grp = myGroups.find((x) => x.id === groupId);
  if (!grp) return;
  activeGroupId = groupId;
  activePeerPhone = null;
  switchPage("page-chat");
  document.getElementById("chatBox").classList.add("open");
  document.getElementById("chatPeerName").textContent = grp.name;
  document.getElementById("chatPeerSub").textContent = `গ্রুপ • ${grp.members.length} সদস্য`;
  document.getElementById("chatPeerAv").style.backgroundImage = "none";
  document.getElementById("chatPeerAv").textContent = initials(grp.name);
  const bg = perChatBg[groupId];
  document.getElementById("chatMsgs").style.backgroundImage = bg ? `url("${bg}")` : "none";
  renderGroupMessages(grp);
};

function renderGroupMessages(grp) {
  const box = document.getElementById("chatMsgs");
  box.innerHTML = grp.messages.length
    ? grp.messages.map((m) => {
      const isMine = m.from === me.phone;
      return `
        <div class="m-row ${isMine ? "me" : "other"}">
          <div style="font-size:10.5px; color:var(--yellow); font-weight:700;">${m.fromName}</div>
          <div>${m.text}</div>
          <div class="m-meta"><span>${m.time}</span></div>
        </div>
      `;
    }).join("")
    : `<div style="text-align:center; font-size:12px; color:var(--muted); margin:auto;">গ্রুপে মেসেজ পাঠান</div>`;
  box.scrollTop = box.scrollHeight;
}

socket.on("group:msgNew", ({ groupId, msg }) => {
  const grp = myGroups.find((x) => x.id === groupId);
  if (grp) {
    grp.messages.push(msg);
    if (activeGroupId === groupId) renderGroupMessages(grp);
  }
});

window.startGroupMode = async function (groupId, mode) {
  ensureAudioCtx();
  const grp = myGroups.find((x) => x.id === groupId);
  if (!grp) return;

  try {
    if (mode === "screen" && navigator.mediaDevices.getDisplayMedia) {
      mediaStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
    } else {
      mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: mode === "video" });
    }
    document.getElementById("localMedia").srcObject = mediaStream;
    document.getElementById("callScreen").classList.add("open");
    document.getElementById("callPeerTitle").textContent = `${grp.name} (${mode === "screen" ? "স্ক্রিন শেয়ার" : "গ্রুপ ভয়েস/কল"})`;
    document.getElementById("callStateLabel").textContent = "গ্রুপ সেশন চালু আছে...";
    socket.emit("group:callSignal", { groupId, fromPhone: me.phone, mode, signalType: "joined", payload: {} });
  } catch (err) {
    showToast(`গ্রুপ ${mode} চালু হয় নাই: ক্যামেরা/মাইক বা স্ক্রিন পারমিশন দিন।`, true);
  }
};

socket.on("group:callSignal", ({ fromName, mode, signalType }) => {
  if (signalType === "joined") {
    playNotifySound();
    showToast(`${fromName} গ্রুপে ${mode} চালু করেছেন।`);
  }
});

// ১-টু-১ ভয়েস কল ও ভিডিও কল (ভিডিও কলে অটো ভিডিও কল স্ক্রিন ওপেন + রিংটোন)
async function setupPeer(callType, isScreen = false) {
  if (isScreen && navigator.mediaDevices.getDisplayMedia) {
    mediaStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
  } else {
    mediaStream = await navigator.mediaDevices.getUserMedia({
      audio: true,
      video: callType === "video"
    });
  }
  document.getElementById("localMedia").srcObject = mediaStream;
  pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
  mediaStream.getTracks().forEach((t) => pc.addTrack(t, mediaStream));
  pc.ontrack = (ev) => {
    document.getElementById("remoteMedia").srcObject = ev.streams[0];
  };
}

window.initiateCall = async function (toPhone, callType) {
  ensureAudioCtx();
  try {
    await setupPeer(callType, false);
    pc.peerPhone = toPhone;
    document.getElementById("callScreen").classList.add("open");
    document.getElementById("answerCallBtn").style.display = "none";
    document.getElementById("callPeerTitle").textContent = `${callType === "video" ? "🎥 ভিডিও কল" : "📞 ভয়েস কল"} → ${toPhone}`;
    document.getElementById("callStateLabel").textContent = "রিং হচ্ছে...";

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    pc.onicecandidate = (ev) => {
      if (ev.candidate) socket.emit("call:ice", { toPhone, candidate: ev.candidate });
    };
    socket.emit("call:start", { fromPhone: me.phone, toPhone, callType, offer });
  } catch (err) {
    showToast("কল শুরু হয় নাই: মাইক্রোফোন বা ক্যামেরা অনুমতি দিন।", true);
  }
};

socket.on("call:ringing", ({ fromPhone, fromName, callType, offer }) => {
  incomingOfferData = { fromPhone, callType, offer };
  startRingtone();
  document.getElementById("callScreen").classList.add("open");
  document.getElementById("callPeerTitle").textContent = `${fromName || fromPhone} (${fromPhone})`;
  document.getElementById("callStateLabel").textContent =
    callType === "video" ? "🎥 ইনকামিং ভিডিও কল আসছে..." : "📞 ইনকামিং ভয়েস কল আসছে...";
  document.getElementById("answerCallBtn").style.display = "block";
});

document.getElementById("answerCallBtn").onclick = async () => {
  if (!incomingOfferData) return;
  stopRingtone();
  ensureAudioCtx();
  const { fromPhone, callType, offer } = incomingOfferData;
  document.getElementById("answerCallBtn").style.display = "none";
  try {
    await setupPeer(callType, false);
    pc.peerPhone = fromPhone;
    pc.onicecandidate = (ev) => {
      if (ev.candidate) socket.emit("call:ice", { toPhone: fromPhone, candidate: ev.candidate });
    };
    await pc.setRemoteDescription(new RTCSessionDescription(offer));
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    socket.emit("call:accept", { toPhone: fromPhone, answer });
    document.getElementById("callStateLabel").textContent = "কল সংযুক্ত হয়েছে";
  } catch (_) {
    showToast("কল রিসিভ করা যায়নি: মিডিয়া অনুমতি দিন।", true);
  }
};

socket.on("call:accepted", async ({ answer }) => {
  stopRingtone();
  if (pc) {
    await pc.setRemoteDescription(new RTCSessionDescription(answer));
    document.getElementById("callStateLabel").textContent = "কল সংযুক্ত হয়েছে";
  }
});

socket.on("call:ice", async ({ candidate }) => {
  if (pc && candidate) {
    await pc.addIceCandidate(new RTCIceCandidate(candidate));
  }
});

function teardownCall() {
  stopRingtone();
  if (mediaStream) mediaStream.getTracks().forEach((t) => t.stop());
  if (pc) pc.close();
  mediaStream = null;
  pc = null;
  incomingOfferData = null;
  document.getElementById("answerCallBtn").style.display = "none";
  document.getElementById("callScreen").classList.remove("open");
}

document.getElementById("endCallBtn").onclick = () => {
  if (pc && pc.peerPhone) {
    socket.emit("call:end", { toPhone: pc.peerPhone });
  }
  teardownCall();
};

socket.on("call:ended", teardownCall);

document.getElementById("chatVoiceBtn").onclick = () => activePeerPhone && initiateCall(activePeerPhone, "audio");
document.getElementById("chatVideoBtn").onclick = () => activePeerPhone && initiateCall(activePeerPhone, "video");

document.getElementById("copyRefBtn").onclick = () => {
  const link = `${window.location.origin}/?ref=${me.code}`;
  navigator.clipboard?.writeText(link);
  playNotifySound();
  showToast("রেফারেল লিংক কপি হয়েছে।");
};

document.getElementById("logoutBtn").onclick = () => {
  sessionStorage.removeItem(SESSION_PHONE_KEY);
  location.reload();
};

function switchPage(pageId) {
  document.querySelectorAll(".bot-nav button").forEach((b) => b.classList.toggle("active", b.dataset.page === pageId));
  document.querySelectorAll(".page").forEach((p) => p.classList.toggle("active", p.id === pageId));
}

document.querySelectorAll(".bot-nav button").forEach((btn) => {
  btn.onclick = () => switchPage(btn.dataset.page);
});
