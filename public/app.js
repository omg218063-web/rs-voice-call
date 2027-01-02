const USERS_KEY = "rs_vc_users_v2";
const SESSION_KEY = "rs_vc_session_phone_v2";

function getUsers() {
  try { return JSON.parse(localStorage.getItem(USERS_KEY)) || {}; }
  catch { return {}; }
}

function saveUsers(users) {
  localStorage.setItem(USERS_KEY, JSON.stringify(users));
}

function getCurrentPhone() {
  return localStorage.getItem(SESSION_KEY);
}

function getCurrentUser() {
  const phone = getCurrentPhone();
  if (!phone) return null;
  const users = getUsers();
  return users[phone] || null;
}

function updateCurrentUser(user) {
  const users = getUsers();
  users[user.phone] = user;
  saveUsers(users);
}

function makeCode() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

function initials(name) {
  const p = (name || "U").trim().split(/\s+/);
  return p.length > 1 ? (p[0][0] + p[1][0]).toUpperCase() : p[0].slice(0, 2).toUpperCase();
}

// URL-এ ?ref= থাকলে অটো রেজিস্ট্রেশন ফর্ম খোলা (যাতে অন্যের আইডি না আসে)
const params = new URLSearchParams(window.location.search);
const refFromUrl = params.get("ref");

const authScreen = document.getElementById("authScreen");
const appScreen = document.getElementById("appScreen");
const registerForm = document.getElementById("registerForm");
const loginForm = document.getElementById("loginForm");
const authError = document.getElementById("authError");

function showRegister() {
  registerForm.style.display = "block";
  loginForm.style.display = "none";
  document.getElementById("tabRegister").className = "btn btn-blue";
  document.getElementById("tabLogin").className = "btn btn-soft";
}

function showLogin() {
  registerForm.style.display = "none";
  loginForm.style.display = "block";
  document.getElementById("tabLogin").className = "btn btn-blue";
  document.getElementById("tabRegister").className = "btn btn-soft";
}

document.getElementById("tabRegister").onclick = showRegister;
document.getElementById("tabLogin").onclick = showLogin;

if (refFromUrl) {
  // রেফারেল লিংক দিয়ে ঢুকলে পুরোনো সেশন ক্লিয়ার করে নতুন রেজিস্ট্রেশন দেখাবে
  localStorage.removeItem(SESSION_KEY);
  document.getElementById("regRef").value = refFromUrl;
  const banner = document.getElementById("refBanner");
  banner.style.display = "block";
  banner.textContent = `রেফারেল কোড ${refFromUrl} পাওয়া গেছে! নিজের আলাদা অ্যাকাউন্ট খুলুন।`;
  showRegister();
}

registerForm.onsubmit = (e) => {
  e.preventDefault();
  authError.textContent = "";
  const name = document.getElementById("regName").value.trim();
  const phone = document.getElementById("regPhone").value.trim();
  const password = document.getElementById("regPass").value.trim();
  const referredBy = document.getElementById("regRef").value.trim();

  const users = getUsers();
  if (users[phone]) {
    authError.textContent = "এই নম্বর দিয়ে আগেই অ্যাকাউন্ট খোলা আছে। লগইন করুন।";
    return;
  }

  const newUser = {
    name,
    phone,
    password,
    code: makeCode(),
    referredBy,
    bio: "RS Voice Call ব্যবহার করছি।",
    avatar: "",
    cover: "",
    bg: "",
    locked: false,
    premium: true,
    messages: [
      { me: false, text: "স্বাগতম! আপনার আলাদা অ্যাকাউন্ট তৈরি হয়েছে।" }
    ],
    calls: []
  };

  users[phone] = newUser;
  saveUsers(users);
  localStorage.setItem(SESSION_KEY, phone);
  if (refFromUrl) window.history.replaceState({}, "", window.location.pathname);
  initApp();
};

loginForm.onsubmit = (e) => {
  e.preventDefault();
  authError.textContent = "";
  const phone = document.getElementById("loginPhone").value.trim();
  const password = document.getElementById("loginPass").value.trim();
  const users = getUsers();
  const user = users[phone];
  if (!user || user.password !== password) {
    authError.textContent = "নম্বর বা পাসওয়ার্ড ভুল হয়েছে।";
    return;
  }
  localStorage.setItem(SESSION_KEY, phone);
  initApp();
};

function initApp() {
  const user = getCurrentUser();
  if (!user) {
    authScreen.style.display = "flex";
    appScreen.style.display = "none";
    return;
  }
  authScreen.style.display = "none";
  appScreen.style.display = "block";
  renderProfile();
  renderChat();
  renderCalls();
}

function renderProfile() {
  const u = getCurrentUser();
  document.getElementById("topCode").textContent = u.code;
  document.getElementById("profileCode").textContent = u.code;
  document.getElementById("profileName").textContent = u.name;
  document.getElementById("profilePhone").textContent = u.phone;
  document.getElementById("profileBio").textContent = u.bio || "কোনো বায়ো দেওয়া হয়নি।";
  document.getElementById("refLinkText").textContent = `${window.location.origin}/?ref=${u.code}`;

  const av = document.getElementById("avatarBox");
  if (u.avatar) { av.style.backgroundImage = `url("${u.avatar}")`; av.textContent = ""; }
  else { av.style.backgroundImage = "none"; av.textContent = initials(u.name); }

  const cv = document.getElementById("coverBox");
  cv.style.backgroundImage = u.cover ? `url("${u.cover}")` : "linear-gradient(135deg,#16326b,#0c162d)";

  document.body.style.backgroundImage = u.bg ? `url("${u.bg}")` : "none";
  document.getElementById("lockBadge").textContent = u.locked ? "🔒 লকড" : "🔓 আনলকড";
  document.getElementById("premiumBadge").style.display = u.premium ? "inline-block" : "none";

  document.getElementById("setName").value = u.name;
  document.getElementById("setBio").value = u.bio;
  document.getElementById("setLock").checked = u.locked;
  document.getElementById("setPremium").checked = u.premium;
}

function renderChat() {
  const u = getCurrentUser();
  const area = document.getElementById("chatArea");
  area.innerHTML = u.messages.map(m =>
    `<div class="bubble ${m.me ? "me" : "other"}">${m.text}</div>`
  ).join("");
  area.scrollTop = area.scrollHeight;
}

document.getElementById("sendMsgBtn").onclick = () => {
  const input = document.getElementById("chatInput");
  const text = input.value.trim();
  if (!text) return;
  const u = getCurrentUser();
  u.messages.push({ me: true, text });
  updateCurrentUser(u);
  input.value = "";
  renderChat();
};

function renderCalls() {
  const u = getCurrentUser();
  const el = document.getElementById("callList");
  if (!u.calls.length) {
    el.innerHTML = `<p style="color:var(--muted); font-size:13px; text-align:center; padding:18px 0;">এখনো কোনো কল লিস্ট নেই।</p>`;
    return;
  }
  el.innerHTML = u.calls.map(c => `
    <div class="call-item">
      <div class="call-left">
        <div class="mini-avatar">${initials(c.name || c.number)}</div>
        <div class="call-info">
          <strong>${c.name || c.number}</strong>
          <span>${c.type} • ${c.time}</span>
        </div>
      </div>
      <button class="call-btn-circle" onclick="makeCall('${c.number}','${c.name || c.number}','ভয়েস কল')">📞</button>
    </div>
  `).join("");
}

window.makeCall = function (number, name, type) {
  const u = getCurrentUser();
  u.calls.unshift({
    number,
    name: name || number,
    type,
    time: new Date().toLocaleTimeString("bn-BD", { hour: "2-digit", minute: "2-digit" })
  });
  updateCurrentUser(u);
  renderCalls();
  alert(`${type} যাচ্ছে: ${name || number}`);
};

document.getElementById("chatAudioBtn").onclick = () => makeCall("ফ্যামিলি", "ফ্যামিলি গ্রুপ", "ভয়েস কল");
document.getElementById("chatVideoBtn").onclick = () => makeCall("ফ্যামিলি", "ফ্যামিলি গ্রুপ", "ভিডিও কল");

// কোড সার্চ
document.getElementById("searchBtn").onclick = () => {
  const q = document.getElementById("searchInput").value.trim();
  const box = document.getElementById("searchResult");
  const users = Object.values(getUsers());
  const found = users.find(x => x.code === q || x.phone === q);
  if (!found) {
    box.innerHTML = `<p style="color:#ff6b6b; font-size:13px;">এই কোড বা নম্বরে কোনো অ্যাকাউন্ট পাওয়া যায়নি।</p>`;
    return;
  }
  box.innerHTML = `
    <div class="call-item">
      <div class="call-left">
        <div class="mini-avatar">${initials(found.name)}</div>
        <div class="call-info">
          <strong>${found.name}</strong>
          <span>কোড: ${found.code} ${found.locked ? "🔒 লকড" : ""}</span>
        </div>
      </div>
      <button class="call-btn-circle" onclick="makeCall('${found.phone}','${found.name}','ভয়েস কল')">📞</button>
    </div>
  `;
};

// ডায়াল প্যাড
const dialModal = document.getElementById("dialModal");
const dialText = document.getElementById("dialText");
let currentDial = "";

document.getElementById("fabDialBtn").onclick = () => { dialModal.classList.add("open"); };
document.getElementById("closeDialBtn").onclick = () => { dialModal.classList.remove("open"); };
document.getElementById("dialBackBtn").onclick = () => { currentDial = currentDial.slice(0, -1); dialText.textContent = currentDial; };
document.getElementById("dialCallBtn").onclick = () => {
  if (!currentDial) return;
  dialModal.classList.remove("open");
  makeCall(currentDial, currentDial, "ভয়েস কল");
  currentDial = "";
  dialText.textContent = "";
};

["1","2","3","4","5","6","7","8","9","*","0","#"].forEach(k => {
  const b = document.createElement("button");
  b.className = "key";
  b.textContent = k;
  b.onclick = () => { currentDial += k; dialText.textContent = currentDial; };
  document.getElementById("keypadGrid").appendChild(b);
});

// প্রোফাইল সেটিংস ও রেফারেল কপি
document.getElementById("copyRefBtn").onclick = () => {
  const txt = document.getElementById("refLinkText").textContent;
  navigator.clipboard?.writeText(txt);
  alert("রেফারেল লিংক কপি হয়েছে: " + txt);
};

document.getElementById("openSettingsBtn").onclick = () => document.getElementById("settingsBox").classList.toggle("open");
document.getElementById("quickLockBtn").onclick = () => {
  const u = getCurrentUser();
  u.locked = !u.locked;
  updateCurrentUser(u);
  renderProfile();
};

function readFile(input, cb) {
  const f = input.files && input.files[0];
  if (!f) return cb(null);
  const r = new FileReader();
  r.onload = () => cb(r.result);
  r.readAsDataURL(f);
}

document.getElementById("saveSettingsBtn").onclick = () => {
  const u = getCurrentUser();
  u.name = document.getElementById("setName").value.trim() || u.name;
  u.bio = document.getElementById("setBio").value.trim();
  u.locked = document.getElementById("setLock").checked;
  u.premium = document.getElementById("setPremium").checked;

  readFile(document.getElementById("setAvatar"), (av) => {
    if (av) u.avatar = av;
    readFile(document.getElementById("setCover"), (cv) => {
      if (cv) u.cover = cv;
      readFile(document.getElementById("setBg"), (bg) => {
        if (bg) u.bg = bg;
        updateCurrentUser(u);
        renderProfile();
        document.getElementById("settingsBox").classList.remove("open");
      });
    });
  });
};

document.getElementById("clearBgBtn").onclick = () => {
  const u = getCurrentUser();
  u.bg = "";
  updateCurrentUser(u);
  renderProfile();
};

document.getElementById("logoutBtn").onclick = () => {
  localStorage.removeItem(SESSION_KEY);
  initApp();
};

document.getElementById("ringtoneBtn").onclick = () => alert("রিংটোন সক্রিয় আছে।");

// নেভিগেশন
document.querySelectorAll(".nav-btn").forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll(".nav-btn").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    const target = btn.dataset.page;
    document.querySelectorAll(".page").forEach(p => p.classList.remove("active"));
    document.getElementById(target).classList.add("active");
    document.getElementById("fabDialBtn").style.display = target === "page-calls" ? "block" : "none";
  };
});

initApp();
