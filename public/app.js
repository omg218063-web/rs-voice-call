const DB_KEY = "rs_vc_messenger_db_v2";
const SESS_KEY = "rs_vc_messenger_sess_v2";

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

// দুইজন ইউজারের মধ্যে মেসেজ সিঙ্ক (একই ব্রাউজারে অপর ইউজার থাকলে তার ইনবক্সেও মেসেজ যাবে)
function deliverMessageToPeer(senderPhone, senderName, targetKey, msgObj) {
  const db = readDB();
  if (db[targetKey]) {
    if (!db[targetKey].threads) db[targetKey].threads = {};
    if (!db[targetKey].threads[senderPhone]) db[targetKey].threads[senderPhone] = [];
    db[targetKey].threads[senderPhone].push({
      fromMe: false,
      senderName,
      text: msgObj.text,
      image: msgObj.image || "",
      time: msgObj.time
    });
  }
  writeDB(db);
}

function randCode() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

function shortInitials(name) {
  const parts = (name || "RS").trim().split(/\s+/);
  return parts.length > 1 ? (parts[0][0] + parts[1][0]).toUpperCase() : parts[0].slice(0, 2).toUpperCase();
}

function nowTime() {
  return new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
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
  alertEl.textContent = `রেফারেল কোড: ${refCode} — নিজের আলাদা অ্যাকাউন্ট খুলুন।`;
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
    bio: "RS Voice Call • ফ্যামিলি ভয়েস ও মেসেঞ্জার",
    avatar: "",
    cover: "",
    locked: false,
    myRooms: ["RS Family Group"],
    rooms: [
      { id: "room_family", title: "ফ্যামিলি ভয়েস গ্রুপ", cat: "Trending", members: 27, bio: "ফ্যামিলি সদস্যদের প্রাইভেট গ্রুপ চ্যাট ও ভয়েস রুম।" },
      { id: "room_ludo", title: "লুডু চ্যালেঞ্জ গ্রুপ", cat: "লুডু", members: 19, bio: "লুডু খেলার আড্ডা ও ভয়েস রুম।" },
      { id: "room_game", title: "গেমিং ও ভয়েস গ্রুপ", cat: "গেম", members: 42, bio: "গেমিং স্কোয়াড রুম ও চ্যাট।" },
      { id: "room_near", title: "উত্তরা নেয়ারবাই গ্রুপ", cat: "Nearby", members: 14, bio: "কাছের সদস্যদের গ্রুপ।" }
    ],
    contacts: [
      {
        id: "01951639460",
        name: "Laboni Apa",
        phone: "01951639460",
        code: "580525",
        avatar: "",
        cover: "",
        bio: "RS Voice Call Member",
        status: "Last seen Today",
        note: "Tap to open Messenger",
        time: "Today"
      }
    ],
    threads: {
      "01951639460": [
        { fromMe: false, senderName: "Laboni Apa", text: "হ্যালো! এখানে মেসেজ করলে সাথে সাথে দেখা যাবে।", time: "11:45 AM" }
      ]
    },
    chatWallpapers: {}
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

let selectedRoomCat = "Trending";
let currentThreadTarget = null; // { id, name, phone, code, avatar, cover, bio, isGroup }

function renderAll() {
  const u = getMe();
  document.getElementById("topName").textContent = u.name;
  document.getElementById("topCode").textContent = u.code;
  document.getElementById("meName").textContent = `⚡ ${u.name}`;
  document.getElementById("meCode").textContent = u.code;
  document.getElementById("mePhone").textContent = u.phone;
  document.getElementById("meBio").textContent = u.bio || "";

  document.getElementById("editName").value = u.name;
  document.getElementById("editBio").value = u.bio || "";

  const coverEl = document.getElementById("meCoverBanner");
  coverEl.style.backgroundImage = u.cover
    ? `url("${u.cover}")`
    : "linear-gradient(135deg, var(--purple-dark), var(--red))";

  [document.getElementById("topAvatar"), document.getElementById("meAvatar")].forEach((el) => {
    if (u.avatar) {
      el.style.backgroundImage = `url("${u.avatar}")`;
      el.textContent = "";
    } else {
      el.style.backgroundImage = "none";
      el.textContent = shortInitials(u.name);
    }
  });

  renderHomeAndContacts();
  renderRooms();
}

function renderHomeAndContacts() {
  const u = getMe();
  const recentEl = document.getElementById("recentList");
  const contactEl = document.getElementById("contactListBox");

  // রেজিস্টার্ড অন্য ইউজারদেরও লিস্টে দেখানো যাতে সত্যিকারের মেসেঞ্জার চ্যাট হয়
  const allDbUsers = Object.values(readDB()).filter((x) => x.phone !== u.phone);
  const mergedPeople = [...u.contacts];
  allDbUsers.forEach((other) => {
    if (!mergedPeople.some((m) => m.phone === other.phone)) {
      mergedPeople.push({
        id: other.phone,
        name: other.name,
        phone: other.phone,
        code: other.code,
        avatar: other.avatar || "",
        cover: other.cover || "",
        bio: other.bio || "RS Voice Call User",
        status: "Online",
        note: `ID: ${other.code}`,
        time: "Now"
      });
    }
  });

  const rows = [
    {
      id: u.phone,
      name: `${u.name} (You)`,
      phone: u.phone,
      code: u.code,
      avatar: u.avatar || "",
      cover: u.cover || "",
      bio: u.bio || "",
      note: `Ref ID: ${u.code}`,
      time: "Now",
      status: "Online"
    },
    ...mergedPeople
  ];

  recentEl.innerHTML = rows.map((c) => {
    const avStyle = c.avatar ? `style="background-image:url('${c.avatar}')"` : "";
    const avText = c.avatar ? "" : shortInitials(c.name);
    return `
      <div class="row-item" data-target-id="${c.id}">
        <div class="row-left">
          <div class="av-md" ${avStyle}>${avText}</div>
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
    `;
  }).join("");

  recentEl.querySelectorAll(".row-item").forEach((el) => {
    const tid = el.dataset.targetId;
    const person = rows.find((x) => String(x.id) === String(tid));
    let pressTimer = null;
    el.addEventListener("touchstart", () => {
      pressTimer = setTimeout(() => openMessengerFor(person, false), 420);
    });
    el.addEventListener("touchend", () => clearTimeout(pressTimer));
    el.addEventListener("click", () => openMessengerFor(person, false));
  });

  contactEl.innerHTML = rows.map((c) => {
    const avStyle = c.avatar ? `style="background-image:url('${c.avatar}')"` : "";
    const avText = c.avatar ? "" : shortInitials(c.name);
    return `
      <div class="row-item" onclick='openProfileModal(${JSON.stringify({
        name: c.name,
        phone: c.phone,
        code: c.code || "",
        avatar: c.avatar || "",
        cover: c.cover || "",
        bio: c.bio || "RS Voice Call Member"
      })})'>
        <div class="row-left">
          <div class="av-md" ${avStyle}>${avText}</div>
          <div class="row-meta">
            <strong>${c.name}</strong>
            <small style="color:var(--yellow);">● ${c.status || "Online"} (প্রোফাইল দেখতে চাপুন)</small>
          </div>
        </div>
        <button class="call-ico-btn" onclick="event.stopPropagation(); placeCall('${c.phone}','${c.name}')">📞</button>
      </div>
    `;
  }).join("");
}

// মেসেঞ্জার চ্যাট খোলা (ব্যক্তি ও গ্রুপ/রুম উভয়ের জন্য)
window.openMessengerFor = function (target, isGroup) {
  currentThreadTarget = { ...target, isGroup: !!isGroup };
  const overlay = document.getElementById("messengerOverlay");
  overlay.classList.add("open");

  document.getElementById("msgPeerName").textContent = target.name;
  document.getElementById("msgPeerSub").textContent = isGroup
    ? "Group Chat • ছবি/নাম চেপে তথ্য দেখুন"
    : `${target.status || "Active now"} • প্রোফাইলে ক্লিক করুন`;

  const peerAv = document.getElementById("msgPeerAvatar");
  if (target.avatar) {
    peerAv.style.backgroundImage = `url("${target.avatar}")`;
    peerAv.textContent = "";
  } else {
    peerAv.style.backgroundImage = "none";
    peerAv.textContent = shortInitials(target.name);
  }

  applyThreadWallpaper();
  renderThreadMessages();
};

function applyThreadWallpaper() {
  const u = getMe();
  const key = currentThreadTarget?.id;
  const canvas = document.getElementById("msgCanvas");
  const wall = (u.chatWallpapers && key && u.chatWallpapers[key]) || "";
  canvas.style.backgroundImage = wall
    ? `linear-gradient(rgba(16,8,30,0.45), rgba(16,8,30,0.45)), url("${wall}")`
    : "linear-gradient(180deg, #1d1033, #120921)";
}

function renderThreadMessages() {
  const u = getMe();
  const key = currentThreadTarget?.id;
  if (!u.threads) u.threads = {};
  const list = u.threads[key] || [];
  const wrap = document.getElementById("msgBubblesWrap");

  wrap.innerHTML = list.length
    ? list.map((m) => `
      <div class="bubble-row ${m.fromMe ? "me" : "other"}">
        <div class="msg-bubble">
          ${!m.fromMe && currentThreadTarget.isGroup ? `<div style="font-size:10.5px; color:var(--yellow); font-weight:700; margin-bottom:2px;">${m.senderName || "Member"}</div>` : ""}
          ${m.image ? `<img src="${m.image}" style="max-width:100%; border-radius:10px; margin-bottom:4px; display:block;" />` : ""}
          <div>${m.text || ""}</div>
          <div class="msg-time">${m.time || ""}</div>
        </div>
      </div>
    `).join("")
    : `<div class="date-pill">কথোপকথন শুরু করুন</div>`;

  const canvas = document.getElementById("msgCanvas");
  canvas.scrollTop = canvas.scrollHeight;
}

document.getElementById("closeMessengerBtn").onclick = () => {
  document.getElementById("messengerOverlay").classList.remove("open");
};

document.getElementById("msgHeaderProfileTrigger").onclick = () => {
  if (!currentThreadTarget) return;
  openProfileModal(currentThreadTarget);
};

document.getElementById("msgSendBtn").onclick = () => {
  const inp = document.getElementById("msgComposerInput");
  const text = inp.value.trim();
  if (!text || !currentThreadTarget) return;
  sendMessageToCurrentThread(text, "");
  inp.value = "";
};

function sendMessageToCurrentThread(text, imageData) {
  const u = getMe();
  const key = currentThreadTarget.id;
  if (!u.threads) u.threads = {};
  if (!u.threads[key]) u.threads[key] = [];

  const msgObj = {
    fromMe: true,
    senderName: u.name,
    text,
    image: imageData || "",
    time: nowTime()
  };

  u.threads[key].push(msgObj);
  saveMe(u);

  if (!currentThreadTarget.isGroup && currentThreadTarget.phone) {
    deliverMessageToPeer(u.phone, u.name, currentThreadTarget.phone, msgObj);
  }

  renderThreadMessages();
}

// চ্যাটের ভেতর ছবি পাঠানো
document.getElementById("msgAttachPhotoBtn").onclick = () => {
  document.getElementById("msgInlinePhotoInput").click();
};
document.getElementById("msgInlinePhotoInput").onchange = (e) => {
  const f = e.target.files && e.target.files[0];
  if (!f) return;
  const r = new FileReader();
  r.onload = () => sendMessageToCurrentThread("📷 ছবি পাঠিয়েছেন", r.result);
  r.readAsDataURL(f);
};

// শুধু এই মেসেঞ্জার চ্যাটের জন্য ব্যাকগ্রাউন্ড ফটো সেট করা
document.getElementById("msgBgPickBtn").onclick = () => {
  document.getElementById("msgBgFileInput").click();
};
document.getElementById("msgBgFileInput").onchange = (e) => {
  const f = e.target.files && e.target.files[0];
  if (!f || !currentThreadTarget) return;
  const r = new FileReader();
  r.onload = () => {
    const u = getMe();
    if (!u.chatWallpapers) u.chatWallpapers = {};
    u.chatWallpapers[currentThreadTarget.id] = r.result;
    saveMe(u);
    applyThreadWallpaper();
  };
  r.readAsDataURL(f);
};

document.getElementById("msgBgClearBtn").onclick = () => {
  if (!currentThreadTarget) return;
  const u = getMe();
  if (u.chatWallpapers) delete u.chatWallpapers[currentThreadTarget.id];
  saveMe(u);
  applyThreadWallpaper();
};

document.getElementById("msgAudioCallBtn").onclick = () => {
  if (currentThreadTarget) placeCall(currentThreadTarget.phone || currentThreadTarget.id, currentThreadTarget.name);
};
document.getElementById("msgVideoCallBtn").onclick = () => {
  if (currentThreadTarget) alert(`🎥 ভিডিও কল যাচ্ছে: ${currentThreadTarget.name}`);
};

// প্রোফাইল ভিউ মোডাল
window.openProfileModal = function (person) {
  document.getElementById("profileViewModal").classList.add("open");
  document.getElementById("pvName").textContent = person.name;
  document.getElementById("pvMeta").textContent = `ID: ${person.code || "N/A"} • Phone: ${person.phone || ""}`;
  document.getElementById("pvBio").textContent = person.bio || "RS Voice Call ফ্যামিলি মেম্বার।";

  const pvAv = document.getElementById("pvAvatar");
  if (person.avatar) {
    pvAv.style.backgroundImage = `url("${person.avatar}")`;
    pvAv.textContent = "";
  } else {
    pvAv.style.backgroundImage = "none";
    pvAv.textContent = shortInitials(person.name);
  }

  document.getElementById("pvCover").style.backgroundImage = person.cover
    ? `url("${person.cover}")`
    : "linear-gradient(135deg, var(--purple-dark), var(--red))";

  document.getElementById("pvCallBtn").onclick = () => {
    document.getElementById("profileViewModal").classList.remove("open");
    placeCall(person.phone || person.id, person.name);
  };
};

document.getElementById("pvCloseBtn").onclick = () => {
  document.getElementById("profileViewModal").classList.remove("open");
};

window.placeCall = function (phone, name) {
  const u = getMe();
  u.contacts.unshift({
    id: phone,
    name: name || phone,
    phone,
    code: "",
    avatar: "",
    cover: "",
    bio: "RS Voice Call Contact",
    status: "Online",
    note: "📞 Audio call",
    time: nowTime()
  });
  saveMe(u);
  renderHomeAndContacts();
  alert(`📞 কল সংযুক্ত হচ্ছে: ${name || phone}`);
};

// রুম ও গ্রুপের ভেতরেও মেসেঞ্জার চ্যাট + ব্যাকগ্রাউন্ড ফটো
function renderRooms() {
  const u = getMe();
  const strip = document.getElementById("myRoomStrip");
  strip.innerHTML = `
    <div class="room-card" id="createRoomCard">
      <div style="font-size:24px; color:var(--yellow);">+</div>
      <div>Create</div>
    </div>
    ${u.myRooms.map((r, idx) => `
      <div class="room-card" onclick="openMessengerFor({ id:'mygrp_${idx}', name:'${r.replace(/'/g, "")}', phone:'', code:'', avatar:'', cover:'', bio:'আমার তৈরি গ্রুপ / রুম' }, true)">
        <div style="font-size:20px;">👥</div>
        <div style="color:var(--yellow); font-weight:700;">${r}</div>
      </div>
    `).join("")}
  `;

  document.getElementById("createRoomCard").onclick = () => {
    const title = prompt("নতুন রুম বা গ্রুপের নাম লিখুন:");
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
        <span style="font-size:12px; color:var(--muted);">👥 ${x.members}</span>
      </div>
      <div style="margin-top:8px; display:flex; justify-content:space-between; align-items:center;">
        <span style="font-size:12px; color:var(--muted);">${x.cat}</span>
        <button class="btn btn-purple" style="width:auto; padding:5px 12px; font-size:12px;" onclick='openMessengerFor(${JSON.stringify({
          id: x.id,
          name: x.title,
          phone: "",
          code: x.cat,
          avatar: "",
          cover: "",
          bio: x.bio
        })}, true)'>Open Group Chat</button>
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

// কন্ট্যাক্টস মেনু
document.getElementById("menuNewContact").onclick = () => {
  const name = prompt("কন্ট্যাক্টের নাম:");
  const phone = prompt("ফোন নম্বর বা কোড:");
  if (!name || !phone) return;
  const u = getMe();
  u.contacts.unshift({ id: phone.trim(), name: name.trim(), phone: phone.trim(), code: "", avatar: "", cover: "", bio: "", status: "Online", note: "New contact", time: "Just now" });
  saveMe(u);
  renderHomeAndContacts();
};

document.getElementById("menuNewGroup").onclick = () => {
  const g = prompt("গ্রুপের নাম:");
  if (!g) return;
  const u = getMe();
  u.myRooms.unshift(g.trim());
  saveMe(u);
  renderRooms();
  switchTab("tab-rooms");
};

document.getElementById("menuCallHistory").onclick = () => alert(`কল রেকর্ড: ${getMe().contacts.length} টি`);
document.getElementById("menuGroups").onclick = () => switchTab("tab-rooms");
document.getElementById("menuChannels").onclick = () => alert("RS Voice Official Channel সক্রিয়।");
document.getElementById("sortToggleBtn").onclick = () => renderHomeAndContacts();

// প্রোফাইল ও ব্যাক কভার ফটো সেটিংস
document.getElementById("quickCoverBtn").onclick = () => document.getElementById("quickCoverInput").click();
document.getElementById("quickCoverInput").onchange = (e) => {
  const f = e.target.files && e.target.files[0];
  if (!f) return;
  const r = new FileReader();
  r.onload = () => {
    const u = getMe();
    u.cover = r.result;
    saveMe(u);
    renderAll();
  };
  r.readAsDataURL(f);
};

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
    fileToDataUrl(document.getElementById("editCoverFile"), (cv) => {
      if (cv) u.cover = cv;
      saveMe(u);
      renderAll();
      document.getElementById("meSettingsPanel").classList.remove("open");
    });
  });
};

document.getElementById("clearMeCoverBtn").onclick = () => {
  const u = getMe();
  u.cover = "";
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

function copyReferralLink() {
  const u = getMe();
  const link = `${window.location.origin}/?ref=${u.code}`;
  navigator.clipboard?.writeText(link);
  alert("রেফারেল লিংক কপি হয়েছে:\n" + link);
}

document.getElementById("topRefBadge").onclick = copyReferralLink;
document.getElementById("meShare").onclick = copyReferralLink;
document.getElementById("meSecurity").onclick = () => {
  const u = getMe();
  u.locked = !u.locked;
  saveMe(u);
  alert(u.locked ? "প্রোফাইল লক চালু হয়েছে।" : "প্রোফাইল লক বন্ধ হয়েছে।");
};
document.getElementById("meMarket").onclick = () => alert("RS Marketplace শীঘ্রই আসছে।");
document.getElementById("meVoice").onclick = () => switchTab("tab-rooms");
document.getElementById("mePremium").onclick = () => alert("RS Premium Gold, Red & Purple ব্যাজ সক্রিয়।");
document.getElementById("meFiles").onclick = () => alert("My Files প্রস্তুত।");
document.getElementById("meBubble").onclick = () => alert("iBubble সক্রিয়।");
document.getElementById("meHelp").onclick = () => alert("RS Voice Call ফ্যামিলি সাপোর্ট সক্রিয়।");

document.getElementById("addStoryBtn").onclick = () => {
  const st = prompt("আপনার Story স্ট্যাটাস লিখুন:");
  if (!st) return;
  const u = getMe();
  u.bio = `✨ ${st.trim()}`;
  saveMe(u);
  renderAll();
};
document.getElementById("openDiscoverBtn").onclick = () => switchTab("tab-rooms");

// ডায়াল প্যাড ও সার্চ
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
    openMessengerFor({
      id: match.phone,
      name: match.name,
      phone: match.phone,
      code: match.code,
      avatar: match.avatar || "",
      cover: match.cover || "",
      bio: match.bio || ""
    }, false);
  } else {
    alert("এই কোড বা নম্বরে কোনো অ্যাকাউন্ট পাওয়া যায়নি।");
  }
};

function switchTab(tabId) {
  document.querySelectorAll(".tab-btn").forEach((b) => b.classList.toggle("active", b.dataset.tab === tabId));
  document.querySelectorAll(".page").forEach((p) => p.classList.toggle("active", p.id === tabId));
}

document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.onclick = () => switchTab(btn.dataset.tab);
});

document.getElementById("openProfileBtn").onclick = () => switchTab("tab-me");

boot();
