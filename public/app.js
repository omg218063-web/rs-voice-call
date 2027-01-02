const DB_KEY = "rs_vc_theme_db_v1";
const SESS_KEY = "rs_vc_theme_sess_v1";

function readDB() {
  try { return JSON.parse(localStorage.getItem(DB_KEY)) || {}; }
  catch { return {}; }
}

function writeDB(db) {
  localStorage.setItem(DB_KEY, JSON.stringify(db));
}

function getMe() {
  const phone = localStorage.getItem(SESS_KEY);
  if (!phone) return null;
  const db = readDB();
  return db[phone] || null;
}

function saveMe(user) {
  const db = readDB();
  db[user.phone] = user;
  writeDB(db);
}

function randCode() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

function shortInitials(name) {
  const parts = (name || "RS").trim().split(/\s+/);
  return parts.length > 1 ? (parts[0][0] + parts[1][0]).toUpperCase() : parts[0].slice(0, 2).toUpperCase();
}

// রেফারেল লিংক (?ref=) থাকলে পুরোনো সেশন ক্লিয়ার করে আলাদা রেজিস্ট্রেশন দেখাবে
const urlParams = new URLSearchParams(window.location.search);
const refCode = urlParams.get("ref");

const authWrap = document.getElementById("authWrap");
const appWrap = document.getElementById("appWrap");
const regForm = document.getElementById("regForm");
const loginForm = document.getElementById("loginForm");
const authErr = document.getElementById("authErr");

function showRegTab() {
  regForm.style.display = "block";
  loginForm.style.display = "none";
  document.getElementById("btnShowReg").className = "btn btn-yellow";
  document.getElementById("btnShowLogin").className = "btn btn-soft";
}

function showLoginTab() {
  regForm.style.display = "none";
  loginForm.style.display = "block";
  document.getElementById("btnShowLogin").className = "btn btn-red";
  document.getElementById("btnShowReg").className = "btn btn-soft";
}

document.getElementById("btnShowReg").onclick = showRegTab;
document.getElementById("btnShowLogin").onclick = showLoginTab;

if (refCode) {
  localStorage.removeItem(SESS_KEY);
  document.getElementById("regRef").value = refCode;
  const alertEl = document.getElementById("refAlert");
  alertEl.style.display = "block";
  alertEl.textContent = `রেফারেল কোড: ${refCode} — নিজের আলাদা রেজিস্ট্রেশন সম্পন্ন করুন।`;
  showRegTab();
}

regForm.onsubmit = (e) => {
  e.preventDefault();
  authErr.textContent = "";
  const name = document.getElementById("regName").value.trim();
  const phone = document.getElementById("regPhone").value.trim();
  const password = document.getElementById("regPass").value.trim();
  const referredBy = document.getElementById("regRef").value.trim();

  const db = readDB();
  if (db[phone]) {
    authErr.textContent = "এই নম্বর দিয়ে আগেই আইডি খোলা আছে। লগইন করুন।";
    return;
  }

  const newUser = {
    name,
    phone,
    password,
    code: randCode(),
    referredBy,
    bio: "RS Voice Call • Family & Voice Rooms",
    avatar: "",
    bg: "",
    locked: false,
    myRooms: ["RS Family Room"],
    rooms: [
      { title: "ফ্যামিলি ভয়েস আড্ডা", cat: "Trending", members: 27 },
      { title: "লুডু চ্যালেঞ্জ রুম", cat: "লুডু", members: 19 },
      { title: "গেমিং ও ভয়েস স্কোয়াড", cat: "গেম", members: 42 },
      { title: "উত্তরা নেয়ারবাই রুম", cat: "Nearby", members: 14 }
    ],
    contacts: [
      { name: "Family Support", phone: "01951639460", status: "Online", note: "Audio call", time: "Today" }
    ],
    chats: {
      "01951639460": [
        { fromMe: false, text: "RS Voice Call-এ আপনাকে স্বাগতম!" }
      ]
    }
  };

  db[phone] = newUser;
  writeDB(db);
  localStorage.setItem(SESS_KEY, phone);
  if (refCode) window.history.replaceState({}, "", window.location.pathname);
  boot();
};

loginForm.onsubmit = (e) => {
  e.preventDefault();
  authErr.textContent = "";
  const phone = document.getElementById("loginPhone").value.trim();
  const password = document.getElementById("loginPass").value.trim();
  const db = readDB();
  const u = db[phone];
  if (!u || u.password !== password) {
    authErr.textContent = "নম্বর বা পাসওয়ার্ড সঠিক নয়।";
    return;
  }
  localStorage.setItem(SESS_KEY, phone);
  boot();
};

function boot() {
  const u = getMe();
  if (!u) {
    authWrap.style.display = "flex";
    appWrap.style.display = "none";
    return;
  }
  authWrap.style.display = "none";
  appWrap.style.display = "block";
  renderAll();
}

let activeChatPhone = "01951639460";
let selectedRoomCat = "Trending";

function renderAll() {
  const u = getMe();
  document.body.style.backgroundImage = u.bg ? `url("${u.bg}")` : "none";

  document.getElementById("topName").textContent = u.name;
  document.getElementById("topCode").textContent = u.code;
  document.getElementById("meName").textContent = `⚡ ${u.name}`;
  document.getElementById("meCode").textContent = u.code;
  document.getElementById("mePhone").textContent = u.phone;
  document.getElementById("meBio").textContent = u.bio || "";
  document.getElementById("meShareShort").textContent = `ref=${u.code} ›`;

  document.getElementById("editName").value = u.name;
  document.getElementById("editBio").value = u.bio || "";

  [document.getElementById("topAvatar"), document.getElementById("meAvatar")].forEach((el) => {
    if (u.avatar) {
      el.style.backgroundImage = `url("${u.avatar}")`;
      el.textContent = "";
    } else {
      el.style.backgroundImage = "none";
      el.textContent = shortInitials(u.name);
    }
  });

  renderRecentAndContacts();
  renderRooms();
  renderChatBox();
}

function renderRecentAndContacts() {
  const u = getMe();
  const recentEl = document.getElementById("recentList");
  const contactEl = document.getElementById("contactListBox");

  const items = [
    { name: `${u.name} (You)`, phone: u.phone, note: `Ref ID: ${u.code}`, time: "Now", status: "Online" },
    ...u.contacts
  ];

  recentEl.innerHTML = items.map((c) => `
    <div class="row-item" onclick="openChatWith('${c.phone}','${c.name}')">
      <div class="row-left">
        <div class="av-md">${shortInitials(c.name)}</div>
        <div class="row-meta">
          <strong>${c.name}</strong>
          <small>${c.note || c.status}</small>
        </div>
      </div>
      <div class="row-right">
        <span class="time-lbl">${c.time || ""}</span>
        <button class="call-ico-btn" onclick="event.stopPropagation(); placeCall('${c.phone}','${c.name}')">📞</button>
      </div>
    </div>
  `).join("");

  contactEl.innerHTML = items.map((c) => `
    <div class="row-item">
      <div class="row-left">
        <div class="av-md">${shortInitials(c.name)}</div>
        <div class="row-meta">
          <strong>${c.name}</strong>
          <small style="color:var(--yellow);">● ${c.status || "Online"}</small>
        </div>
      </div>
      <button class="call-ico-btn" onclick="placeCall('${c.phone}','${c.name}')">📞</button>
    </div>
  `).join("");
}

window.openChatWith = function (phone, name) {
  activeChatPhone = phone;
  document.getElementById("activeChatBox").style.display = "block";
  document.getElementById("chatWithTitle").textContent = name;
  renderChatBox();
};

function renderChatBox() {
  const u = getMe();
  const list = u.chats[activeChatPhone] || [];
  const box = document.getElementById("chatMsgList");
  box.innerHTML = list.length
    ? list.map((m) => `<div class="msg ${m.fromMe ? "me" : "other"}">${m.text}</div>`).join("")
    : `<div style="font-size:12px;color:var(--muted);">মেসেজ শুরু করুন।</div>`;
  box.scrollTop = box.scrollHeight;
}

document.getElementById("sendChatMsgBtn").onclick = () => {
  const inp = document.getElementById("chatTextInput");
  const txt = inp.value.trim();
  if (!txt) return;
  const u = getMe();
  if (!u.chats[activeChatPhone]) u.chats[activeChatPhone] = [];
  u.chats[activeChatPhone].push({ fromMe: true, text: txt });
  saveMe(u);
  inp.value = "";
  renderChatBox();
};

document.getElementById("closeChatBoxBtn").onclick = () => {
  document.getElementById("activeChatBox").style.display = "none";
};

document.getElementById("chatCallBtn").onclick = () => {
  placeCall(activeChatPhone, document.getElementById("chatWithTitle").textContent);
};

window.placeCall = function (phone, name) {
  const u = getMe();
  u.contacts.unshift({
    name: name || phone,
    phone,
    status: "Online",
    note: "📞 Audio call",
    time: new Date().toLocaleTimeString("bn-BD", { hour: "2-digit", minute: "2-digit" })
  });
  saveMe(u);
  renderRecentAndContacts();
  alert(`📞 কল সংযুক্ত হচ্ছে: ${name || phone}`);
};

function renderRooms() {
  const u = getMe();
  const strip = document.getElementById("myRoomStrip");
  strip.innerHTML = `
    <div class="room-card" id="createRoomCard">
      <div style="font-size:24px; color:var(--yellow);">+</div>
      <div>Create</div>
    </div>
    ${u.myRooms.map((r) => `
      <div class="room-card" onclick="alert('রুমে যুক্ত হয়েছেন: ${r}')">
        <div style="font-size:20px;">🎙️</div>
        <div style="color:var(--yellow); font-weight:700;">${r}</div>
      </div>
    `).join("")}
  `;
  document.getElementById("createRoomCard").onclick = () => {
    const title = prompt("নতুন রুমের নাম লিখুন:");
    if (!title) return;
    const cur = getMe();
    cur.myRooms.push(title.trim());
    saveMe(cur);
    renderRooms();
  };

  const filtered = u.rooms.filter((x) => x.cat === selectedRoomCat);
  document.getElementById("roomListBox").innerHTML = filtered.map((x) => `
    <div class="big-room-card">
      <div style="display:flex; justify-content:space-between; align-items:center;">
        <strong style="color:var(--yellow);">${x.title}</strong>
        <span style="font-size:12px; color:var(--muted);">👤 ${x.members}</span>
      </div>
      <div style="margin-top:8px; display:flex; justify-content:space-between; align-items:center;">
        <span style="font-size:12px; color:var(--muted);">${x.cat}</span>
        <button class="btn btn-purple" style="width:auto; padding:5px 12px; font-size:12px;" onclick="alert('রুমে যোগ দিয়েছেন: ${x.title}')">Join Room</button>
      </div>
    </div>
  `).join("");
}

document.querySelectorAll("#roomChips .chip").forEach((ch) => {
  ch.onclick = () => {
    document.querySelectorAll("#roomChips .chip").forEach((b) => b.classList.remove("active"));
    ch.classList.add("active");
    selectedRoomCat = ch.dataset.cat;
    renderRooms();
  };
});

document.getElementById("subRoom").onclick = () => {
  document.getElementById("subRoom").classList.add("active");
  document.getElementById("subExplore").classList.remove("active");
};
document.getElementById("subExplore").onclick = () => {
  document.getElementById("subExplore").classList.add("active");
  document.getElementById("subRoom").classList.remove("active");
};

// কন্ট্যাক্টস অ্যাকশন
document.getElementById("menuNewContact").onclick = () => {
  const name = prompt("কন্ট্যাক্টের নাম:");
  const phone = prompt("ফোন নম্বর বা কোড:");
  if (!name || !phone) return;
  const u = getMe();
  u.contacts.unshift({ name: name.trim(), phone: phone.trim(), status: "Online", note: "New contact", time: "Just now" });
  saveMe(u);
  renderRecentAndContacts();
};

document.getElementById("menuNewGroup").onclick = () => {
  const g = prompt("গ্রুপের নাম:");
  if (!g) return;
  const u = getMe();
  u.myRooms.unshift(g.trim());
  saveMe(u);
  renderRooms();
  alert("নতুন গ্রুপ তৈরি হয়েছে: " + g);
};

document.getElementById("menuCallHistory").onclick = () => {
  alert(`মোট কল রেকর্ড: ${getMe().contacts.length} টি`);
};
document.getElementById("menuGroups").onclick = () => switchTab("tab-rooms");
document.getElementById("menuChannels").onclick = () => alert("RS Voice Official Channel সক্রিয়।");
document.getElementById("sortToggleBtn").onclick = () => renderRecentAndContacts();

// প্রোফাইল ও সেটিংস
function copyReferralLink() {
  const u = getMe();
  const link = `${window.location.origin}/?ref=${u.code}`;
  navigator.clipboard?.writeText(link);
  alert("রেফারেল লিংক কপি হয়েছে:\n" + link);
}

document.getElementById("topRefBadge").onclick = copyReferralLink;
document.getElementById("meShare").onclick = copyReferralLink;
document.getElementById("meOpenSettings").onclick = () => {
  document.getElementById("meSettingsPanel").classList.toggle("open");
};

function fileToDataUrl(inp, cb) {
  const f = inp.files && inp.files[0];
  if (!f) return cb(null);
  const r = new FileReader();
  r.onload = () => cb(r.result);
  r.readAsDataURL(f);
}

document.getElementById("saveMeSettingsBtn").onclick = () => {
  const u = getMe();
  u.name = document.getElementById("editName").value.trim() || u.name;
  u.bio = document.getElementById("editBio").value.trim();

  fileToDataUrl(document.getElementById("editAvatarFile"), (av) => {
    if (av) u.avatar = av;
    fileToDataUrl(document.getElementById("editBgFile"), (bg) => {
      if (bg) u.bg = bg;
      saveMe(u);
      renderAll();
      document.getElementById("meSettingsPanel").classList.remove("open");
    });
  });
};

document.getElementById("clearMeBgBtn").onclick = () => {
  const u = getMe();
  u.bg = "";
  saveMe(u);
  renderAll();
};

document.getElementById("doLogoutBtn").onclick = () => {
  localStorage.removeItem(SESS_KEY);
  boot();
};

document.getElementById("meSwitchAcc").onclick = () => {
  localStorage.removeItem(SESS_KEY);
  showLoginTab();
  boot();
};

document.getElementById("meSecurity").onclick = () => {
  const u = getMe();
  u.locked = !u.locked;
  saveMe(u);
  alert(u.locked ? "প্রোফাইল সিকিউরিটি লক চালু হয়েছে।" : "প্রোফাইল লক বন্ধ করা হয়েছে।");
};

document.getElementById("meMarket").onclick = () => alert("RS Marketplace শীঘ্রই আসছে।");
document.getElementById("meVoice").onclick = () => switchTab("tab-rooms");
document.getElementById("mePremium").onclick = () => alert("RS Premium Gold & Purple ব্যাজ সক্রিয় আছে।");
document.getElementById("meFiles").onclick = () => alert("My Files সেকশন প্রস্তুত।");
document.getElementById("meBubble").onclick = () => alert("iBubble ফ্লোটিং চ্যাট সক্রিয়।");
document.getElementById("meHelp").onclick = () => alert("সাপোর্টের জন্য RS Voice Call ফ্যামিলি কোডে মেসেজ করুন।");

document.getElementById("addStoryBtn").onclick = () => {
  const st = prompt("আপনার Story স্ট্যাটাস লিখুন:");
  if (!st) return;
  const u = getMe();
  u.bio = `✨ ${st.trim()}`;
  saveMe(u);
  renderAll();
};

document.getElementById("openDiscoverBtn").onclick = () => switchTab("tab-rooms");

// ডায়াল প্যাড ও কোড সার্চ
const dialModal = document.getElementById("dialModal");
const dialNumberView = document.getElementById("dialNumberView");
let dialBuf = "";

["1","2","3","4","5","6","7","8","9","*","0","#"].forEach((k) => {
  const b = document.createElement("button");
  b.className = "key";
  b.textContent = k;
  b.onclick = () => { dialBuf += k; dialNumberView.textContent = dialBuf; };
  document.getElementById("dialPadKeys").appendChild(b);
});

document.getElementById("openDialPadBtn").onclick = () => dialModal.classList.add("open");
document.getElementById("dialCloseBtn").onclick = () => dialModal.classList.remove("open");
document.getElementById("dialDelBtn").onclick = () => { dialBuf = dialBuf.slice(0, -1); dialNumberView.textContent = dialBuf; };
document.getElementById("dialCallNowBtn").onclick = () => {
  if (!dialBuf) return;
  dialModal.classList.remove("open");
  placeCall(dialBuf, dialBuf);
  dialBuf = "";
  dialNumberView.textContent = "";
};

document.getElementById("openCodeSearchBtn").onclick = () => {
  const q = prompt("ফ্যামিলি কোড বা নম্বর দিয়ে খুঁজুন:");
  if (!q) return;
  const db = Object.values(readDB());
  const match = db.find((x) => x.code === q.trim() || x.phone === q.trim());
  if (match) {
    openChatWith(match.phone, match.name);
    switchTab("tab-chats");
  } else {
    alert("এই কোড বা নম্বরে কোনো ইউজার পাওয়া যায়নি।");
  }
};

// ট্যাব নেভিগেশন
function switchTab(tabId) {
  document.querySelectorAll(".tab-btn").forEach((b) => b.classList.toggle("active", b.dataset.tab === tabId));
  document.querySelectorAll(".page").forEach((p) => p.classList.toggle("active", p.id === tabId));
}

document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.onclick = () => switchTab(btn.dataset.tab);
});

document.getElementById("openProfileBtn").onclick = () => switchTab("tab-me");

boot();
