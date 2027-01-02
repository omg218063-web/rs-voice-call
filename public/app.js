const socket = io({ reconnection: true, reconnectionDelay: 200, reconnectionDelayMax: 800 });
const SESSION_PHONE_KEY = "rs_vc_live_phone";
const SAVED_PHONE_KEY = "rs_vc_saved_phone";

let me = null;
let myGroups = [];
let visibleStories = [];
let peerMetaCache = new Map();
let activePeerPhone = null;
let activePeerUser = null;
let activeGroupId = null;
let pc = null;
let mediaStream = null;
let incomingOfferData = null;
let activeCallType = "audio";
let callSeconds = 0;
let callTimer = null;
let micMuted = false;
let camOff = false;
let facingMode = "user";
let settingsChatBg = "";

let pickerItems = [];
let selectedPickerId = null;
let activeMediaFilter = "all";

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js").catch(() => {});
}

function requestShutterPermission() {
  if ("Notification" in window && Notification.permission === "default") {
    Notification.requestPermission().catch(() => {});
  }
}

async function showShutterNotification(title, body) {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  try {
    if ("serviceWorker" in navigator) {
      const reg = await navigator.serviceWorker.ready;
      if (reg && reg.showNotification) {
        await reg.showNotification(title || "RS Voice Call", {
          body: body || "নতুন আপডেট এসেছে",
          vibrate: [200, 100, 200],
          tag: "rs-vc-alert",
          renotify: true
        });
        return;
      }
    }
    new Notification(title || "RS Voice Call", { body: body || "নতুন আপডেট এসেছে" });
  } catch (_) {}
}

function toast(text, isErr = false) {
  const el = document.getElementById("toast");
  el.textContent = text;
  el.className = isErr ? "toast show err" : "toast show";
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove("show"), 3200);
}

function showPostingBadge(ms = 900) {
  const b = document.getElementById("postingBadge");
  b.classList.add("show");
  clearTimeout(b._t);
  b._t = setTimeout(() => b.classList.remove("show"), ms);
}

function hidePostingBadge() {
  const b = document.getElementById("postingBadge");
  clearTimeout(b._t);
  b.classList.remove("show");
}

function formatPresenceText(userObj) {
  if (!userObj) return "অফলাইন";
  if (userObj.online) return "🟢 Online এখন";
  const ts = userObj.lastSeen || Date.now();
  const diffSec = Math.max(10, Math.floor((Date.now() - ts) / 1000));
  const mins = Math.floor(diffSec / 60);
  if (mins < 1) return "কয়েক সেকেন্ড আগে অফলাইন";
  if (mins < 60) return `${mins} মিনিট আগে অফলাইন`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} ঘণ্টা আগে অফলাইন`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} দিন আগে অফলাইন`;
  const months = Math.floor(days / 30);
  return `${months} মাস আগে অফলাইন`;
}

function compressImageFile(file, maxW = 560, quality = 0.7) {
  return new Promise((resolve, reject) => {
    if (!file) return resolve("");
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("ফাইল পড়া যায়নি"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => resolve(reader.result);
      img.onload = () => {
        const scale = Math.min(1, maxW / img.width);
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    if (!file) return resolve("");
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("মিডিয়া ফাইল পড়া যায়নি"));
    reader.onload = () => resolve(reader.result);
    reader.readAsDataURL(file);
  });
}

const refCode = new URLSearchParams(window.location.search).get("ref");
if (refCode) {
  sessionStorage.removeItem(SESSION_PHONE_KEY);
  document.getElementById("regRef").value = refCode;
  const b = document.getElementById("refNotice");
  b.style.display = "block";
  b.textContent = `রেফারেল কোড: ${refCode} — নিজের আলাদা রেজিস্ট্রেশন করুন।`;
} else {
  const rememberedPhone = localStorage.getItem(SAVED_PHONE_KEY) || sessionStorage.getItem(SESSION_PHONE_KEY);
  if (rememberedPhone) {
    fetch(`/api/search?q=${encodeURIComponent(rememberedPhone)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && d.user) enterApp(d.user);
      })
      .catch(() => {});
  }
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
  requestShutterPermission();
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
  requestShutterPermission();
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
  localStorage.setItem(SAVED_PHONE_KEY, user.phone);
  sessionStorage.setItem(SESSION_PHONE_KEY, user.phone);
  requestShutterPermission();
  document.getElementById("authScreen").style.display = "none";
  document.getElementById("appScreen").style.display = "block";
  socket.emit("auth:registerSocket", user.phone);
  renderAll();
}

socket.on("connect", () => {
  if (me && me.phone) socket.emit("auth:registerSocket", me.phone);
});

socket.on("user:sync", (u) => { me = u; renderAll(); });
socket.on("groups:sync", (g) => {
  myGroups = g || [];
  renderRooms();
  if (activeGroupId) {
    const cur = myGroups.find((x) => x.id === activeGroupId);
    if (cur) renderGroupMessages(cur);
  }
});
socket.on("stories:sync", (st) => {
  visibleStories = st || [];
  renderStoryStrip();
  if (document.getElementById("storyFeedView").style.display !== "none") {
    renderStoriesFeed();
  }
});
socket.on("story:posted", () => {
  hidePostingBadge();
});

socket.on("system:alert", ({ type, title, text }) => {
  toast(text, type === "error");
  if (type === "notify") {
    showShutterNotification(title || "RS Voice Call", text);
  }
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

  renderStoryStrip();
  renderChatRows();
  renderIncomingReqs();
  renderRooms();
  if (activePeerPhone) renderChatBody();
}

// হিস্ট্রি স্ট্রিপ ও ইমো-স্টাইল Add Story গ্রিড
function renderStoryStrip() {
  const strip = document.getElementById("storyStrip");
  const createBtnHtml = `
    <div class="story-col" onclick="openStoryModal('picker')">
      <div class="story-circle">📷<span class="story-plus">+</span></div>
      <span>Story</span>
    </div>`;

  const itemsHtml = visibleStories.map((s) => `
    <div class="story-col" onclick="openStoryModal('feed')">
      <div class="story-circle" style="${s.image ? `background-image:url('${s.image}')` : ''}">
        ${s.image ? "" : (s.mediaType && s.mediaType.startsWith("video") ? "🎥" : (s.mediaType && s.mediaType.startsWith("audio") ? "🎧" : initials(s.ownerName)))}
      </div>
      <span>${s.ownerName}</span>
    </div>`).join("");

  strip.innerHTML = createBtnHtml + itemsHtml;
}

function setStoryViewMode(mode) {
  const isFeed = mode === "feed";
  document.getElementById("addStoryPickerView").style.display = isFeed ? "none" : "block";
  document.getElementById("storyFeedView").style.display = isFeed ? "block" : "none";
  document.getElementById("storyModalTitle").textContent = isFeed ? "🎬 Stories Feed" : "Add Story";
  document.getElementById("switchToFeedModeBtn").textContent = isFeed ? "+ Add Story" : "🎬 ফিড দেখুন";
  if (isFeed) renderStoriesFeed();
  else renderPickerGrid();
}

window.openStoryModal = (mode = "picker") => {
  document.getElementById("storyModal").classList.add("open");
  setStoryViewMode(mode);
};

document.getElementById("closeStoryModalBtn").onclick = () => {
  document.getElementById("storyModal").classList.remove("open");
};

document.getElementById("switchToFeedModeBtn").onclick = () => {
  const curFeed = document.getElementById("storyFeedView").style.display !== "none";
  setStoryViewMode(curFeed ? "picker" : "feed");
};

document.getElementById("pickFromDeviceBtn").onclick = () => {
  document.getElementById("storyDeviceFileInput").click();
};

document.querySelectorAll(".filter-chip").forEach((chip) => {
  chip.onclick = () => {
    document.querySelectorAll(".filter-chip").forEach((c) => c.classList.remove("active"));
    chip.classList.add("active");
    activeMediaFilter = chip.dataset.filter;
    renderPickerGrid();
  };
});

document.getElementById("storyDeviceFileInput").onchange = async (e) => {
  const files = Array.from(e.target.files || []);
  if (!files.length) return;
  for (const f of files) {
    if (f.size > 14 * 1024 * 1024) {
      toast("দ্রুত পোস্ট হওয়ার জন্য ১৪ MB-এর কম সাইজের ফাইল সিলেক্ট করুন।", true);
      continue;
    }
    try {
      let dataUrl = "";
      if (f.type.startsWith("image/")) {
        dataUrl = await compressImageFile(f, 640, 0.72);
      } else {
        dataUrl = await readFileAsDataUrl(f);
      }
      const item = {
        id: `pk_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        name: f.name,
        type: f.type || "application/octet-stream",
        dataUrl
      };
      pickerItems.unshift(item);
      selectedPickerId = item.id;
    } catch (err) {
      toast(err.message, true);
    }
  }
  e.target.value = "";
  renderPickerGrid();
};

function renderPickerGrid() {
  const grid = document.getElementById("mediaPickerGrid");
  const filtered = pickerItems.filter((it) => {
    if (activeMediaFilter === "all") return true;
    return it.type.startsWith(`${activeMediaFilter}/`);
  });

  if (!filtered.length) {
    grid.innerHTML = `
      <div style="grid-column: 1 / -1; padding: 36px 16px; text-align:center; color:var(--muted);">
        <div style="font-size:15px; font-weight:700; color:var(--yellow); margin-bottom:6px;">ফোন থেকে ছবি, ভিডিও বা অডিও সিলেক্ট করুন</div>
        <div style="font-size:12.5px; margin-bottom:14px;">উপরের "+ ফোন থেকে আনুন" বাটনে চাপ দিয়ে ফাইল সিলেক্ট করুন, তারপর নিচের নীল ➤ বাটনে চাপলেই হিস্ট্রি পোস্ট হয়ে যাবে।</div>
        <button class="btn btn-y" style="max-width:210px;" onclick="document.getElementById('storyDeviceFileInput').click()">+ ফোন থেকে আনুন</button>
      </div>`;
    return;
  }

  grid.innerHTML = filtered.map((it) => {
    const isSel = it.id === selectedPickerId;
    let thumbHtml = "";
    if (it.type.startsWith("video/")) {
      thumbHtml = `<video src="${it.dataUrl}" muted playsinline></video>`;
    } else if (it.type.startsWith("image/")) {
      thumbHtml = `<img src="${it.dataUrl}" alt="${it.name}" />`;
    } else {
      thumbHtml = `<div class="picker-audio-tile"><span>🎧</span><span>${it.name}</span></div>`;
    }
    return `
      <div class="picker-slot ${isSel ? "selected" : ""}" onclick="selectPickerItem('${it.id}')">
        ${thumbHtml}
        <div class="picker-circle">${isSel ? "✓" : ""}</div>
      </div>`;
  }).join("");
}

window.selectPickerItem = (id) => {
  selectedPickerId = id;
  renderPickerGrid();
};

// এক-ক্লিক Send বাটন: সাথে সাথে "Posting..." + ফিডে যুক্ত হয়ে যায়
document.getElementById("instantSendStoryBtn").onclick = () => {
  if (!me) return;
  const chosen = pickerItems.find((x) => x.id === selectedPickerId) || pickerItems[0];
  if (!chosen) {
    document.getElementById("storyDeviceFileInput").click();
    return;
  }

  const storyId = `st_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
  const isImage = chosen.type.startsWith("image/");
  const isMedia = chosen.type.startsWith("video/") || chosen.type.startsWith("audio/");

  const payload = {
    id: storyId,
    ownerPhone: me.phone,
    text: "",
    image: isImage ? chosen.dataUrl : "",
    mediaData: isMedia ? chosen.dataUrl : "",
    mediaType: isMedia ? chosen.type : "",
    mediaName: chosen.name
  };

  const localStory = {
    ...payload,
    ownerName: me.name,
    ownerAvatar: me.avatar || "",
    likes: [],
    comments: [],
    time: new Date().toLocaleTimeString("bn-BD", { hour: "2-digit", minute: "2-digit" }),
    createdAt: Date.now()
  };

  visibleStories = [localStory, ...visibleStories.filter((x) => x.id !== storyId)];
  renderStoryStrip();
  showPostingBadge(1100);
  setStoryViewMode("feed");

  socket.emit("story:create", payload);
};

window.toggleStoryLike = (storyId) => {
  if (!me) return;
  visibleStories = visibleStories.map((s) => {
    if (s.id !== storyId) return s;
    const likes = Array.isArray(s.likes) ? [...s.likes] : [];
    const idx = likes.indexOf(me.phone);
    if (idx >= 0) likes.splice(idx, 1);
    else likes.push(me.phone);
    return { ...s, likes };
  });
  renderStoriesFeed();
  socket.emit("story:like", { storyId, actorPhone: me.phone });
};

window.submitStoryComment = (ev, storyId) => {
  ev.preventDefault();
  if (!me) return;
  const inp = document.getElementById(`cmtInp_${storyId}`);
  const txt = inp ? inp.value.trim() : "";
  if (!txt) return;

  const newCmt = {
    id: `cmt_${Date.now()}`,
    fromPhone: me.phone,
    fromName: me.name,
    text: txt,
    time: new Date().toLocaleTimeString("bn-BD", { hour: "2-digit", minute: "2-digit" })
  };
  visibleStories = visibleStories.map((s) => {
    if (s.id !== storyId) return s;
    const comments = Array.isArray(s.comments) ? [...s.comments, newCmt] : [newCmt];
    return { ...s, comments };
  });
  renderStoriesFeed();
  socket.emit("story:comment", { storyId, actorPhone: me.phone, text: txt });
};

function renderStoriesFeed() {
  const box = document.getElementById("storiesFeedBox");
  if (!visibleStories.length) {
    box.innerHTML = `<div class="box-card" style="text-align:center; color:var(--muted);">এখনো কোনো হিস্ট্রি নেই।</div>`;
    return;
  }

  box.innerHTML = visibleStories.map((s) => {
    const likesArr = Array.isArray(s.likes) ? s.likes : [];
    const commentsArr = Array.isArray(s.comments) ? s.comments : [];
    const isLiked = me && likesArr.includes(me.phone);

    let mediaHtml = "";
    if (s.mediaData && s.mediaType && s.mediaType.startsWith("video")) {
      mediaHtml = `<div class="tiktok-media-box"><video src="${s.mediaData}" controls playsinline loop></video></div>`;
    } else if (s.mediaData && s.mediaType && s.mediaType.startsWith("audio")) {
      mediaHtml = `
        <div class="tiktok-media-box" style="padding:10px;">
          <div style="font-size:12px; color:var(--yellow); margin-bottom:4px;">🎧 ${s.mediaName || "অডিও"}</div>
          <audio src="${s.mediaData}" controls></audio>
        </div>`;
    }
    if (s.image) {
      mediaHtml += `<div class="tiktok-media-box"><img src="${s.image}" alt="story" /></div>`;
    }

    const commentsHtml = commentsArr.map((c) => `
      <div class="tt-comment-item">
        <strong style="color:var(--yellow);">${c.fromName}:</strong> ${c.text}
        <span style="font-size:10px; color:var(--muted); float:right;">${c.time || ""}</span>
      </div>`).join("");

    return `
      <div class="tiktok-card">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <div style="display:flex; align-items:center; gap:8px;">
            <div class="av-48" style="width:36px; height:36px; font-size:12px; ${s.ownerAvatar ? `background-image:url('${s.ownerAvatar}')` : ''}">
              ${s.ownerAvatar ? "" : initials(s.ownerName)}
            </div>
            <strong style="color:var(--yellow); font-size:14px;">${s.ownerName}</strong>
          </div>
          <span style="font-size:11px; color:var(--muted);">${s.time || ""}</span>
        </div>

        ${s.text ? `<div style="font-size:14px; margin-top:10px; line-height:1.45;">${s.text}</div>` : ""}
        ${mediaHtml}

        <div class="tiktok-actions-row">
          <button class="tt-pill ${isLiked ? "liked" : ""}" onclick="toggleStoryLike('${s.id}')">
            ${isLiked ? "❤️" : "🤍"} লাইক (${likesArr.length})
          </button>
          <span style="font-size:12px; color:var(--muted);">💬 কমেন্ট (${commentsArr.length})</span>
        </div>

        <div class="tt-comments-box">
          ${commentsHtml || `<div style="font-size:11.5px; color:var(--muted); margin-bottom:6px;">এখনো কোনো কমেন্ট নেই।</div>`}
          <form class="tt-comment-form" onsubmit="submitStoryComment(event, '${s.id}')">
            <input id="cmtInp_${s.id}" type="text" placeholder="কমেন্ট লিখুন..." />
            <button type="submit" class="btn btn-y" style="width:auto; padding:6px 12px; border-radius:999px; font-size:12px;">পাঠান</button>
          </form>
        </div>
      </div>`;
  }).join("");
}

// দ্রুত চ্যাট লিস্ট ও কন্ট্যাক্টস
async function fetchPeerCached(phone) {
  if (peerMetaCache.has(phone)) return peerMetaCache.get(phone);
  try {
    const r = await fetch(`/api/search?q=${encodeURIComponent(phone)}`);
    if (r.ok) {
      const d = await r.json();
      peerMetaCache.set(phone, d.user);
      return d.user;
    }
  } catch (_) {}
  return { name: phone, phone, online: false, lastSeen: Date.now(), avatar: "" };
}

async function renderChatRows() {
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

  const rows = await Promise.all(friends.map(async (fPhone) => {
    const fUser = await fetchPeerCached(fPhone);
    const msgs = (me.messages && me.messages[fPhone]) || [];
    const last = msgs.length ? msgs[msgs.length - 1] : null;
    const subTxt = last ? (last.text || "📷 ছবি") : formatPresenceText(fUser);

    return `
      <div class="list-row" onclick="openChat('${fPhone}')">
        <div class="row-l">
          <div class="av-48" style="${fUser.avatar ? `background-image:url('${fUser.avatar}')` : ''}" onclick="event.stopPropagation(); openPeerProfile('${fPhone}')">
            ${fUser.avatar ? "" : initials(fUser.name)}
            ${fUser.online ? `<span class="av-dot"></span>` : ""}
          </div>
          <div class="row-txt">
            <div class="row-title">${fUser.name}</div>
            <div class="row-desc">${subTxt}</div>
          </div>
        </div>
        <div class="row-r">
          <span class="row-time">${last ? last.time : ""}</span>
          <button class="call-ico-btn" onclick="event.stopPropagation(); makeCall('${fPhone}','audio')">📞</button>
        </div>
      </div>`;
  }));

  chatBox.innerHTML = rows.join("");
  contactBox.innerHTML = rows.join("");
}

window.openPeerProfile = async (peerPhone) => {
  const user = await fetchPeerCached(peerPhone);
  activePeerUser = user;

  document.getElementById("peerProfName").textContent = user.name;
  document.getElementById("peerProfStatus").textContent = formatPresenceText(user);
  document.getElementById("peerProfCode").textContent = user.code;
  document.getElementById("peerProfPhone").textContent = user.phone;
  document.getElementById("peerProfBio").textContent = user.bio || "কোনো বায়ো লেখা হয়নি।";

  document.getElementById("peerCoverBox").style.backgroundImage = user.cover
    ? `url("${user.cover}")`
    : "linear-gradient(135deg, var(--purple-deep), var(--red))";

  const av = document.getElementById("peerAvBox");
  if (user.avatar) { av.style.backgroundImage = `url("${user.avatar}")`; av.textContent = ""; }
  else { av.style.backgroundImage = "none"; av.textContent = initials(user.name); }

  document.getElementById("peerProfileModal").classList.add("open");
};

document.getElementById("closePeerProfileBtn").onclick = () => {
  document.getElementById("peerProfileModal").classList.remove("open");
};
document.getElementById("peerProfChatBtn").onclick = () => {
  document.getElementById("peerProfileModal").classList.remove("open");
  if (activePeerUser) openChat(activePeerUser.phone);
};
document.getElementById("peerProfCallBtn").onclick = () => {
  document.getElementById("peerProfileModal").classList.remove("open");
  if (activePeerUser) makeCall(activePeerUser.phone, "audio");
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
  peerMetaCache.set(u.phone, u);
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
  socket.emit("friend:sendReq", { fromPhone: me.phone, targetPhone });
};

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
  socket.emit("friend:decideReq", { myPhone: me.phone, requesterPhone, accept });
};

document.getElementById("openEditDrawerBtn").onclick = () => {
  switchPage("page-me");
  document.getElementById("editProfileDrawer").classList.toggle("open");
};
document.getElementById("closeEditDrawerBtn").onclick = () => {
  document.getElementById("editProfileDrawer").classList.remove("open");
};
document.getElementById("settingsRow").onclick = () => {
  switchPage("page-me");
  document.getElementById("settingsChatBgDrawer").classList.toggle("open");
};
document.getElementById("openFullEditFromSettingsBtn").onclick = () => {
  document.getElementById("editProfileDrawer").classList.add("open");
};

document.getElementById("settingsChatBgFile").onchange = async (e) => {
  const f = e.target.files && e.target.files[0];
  if (!f) return;
  settingsChatBg = await compressImageFile(f, 800, 0.72);
  document.getElementById("chatBody").style.backgroundImage = `url("${settingsChatBg}")`;
  toast("সেটিংস থেকে চ্যাট ব্যাকগ্রাউন্ড সেভ হয়েছে।");
};

document.getElementById("meCoverUploadBtn").onclick = () => document.getElementById("meCoverFile").click();
document.getElementById("meCoverFile").onchange = async (e) => {
  const f = e.target.files && e.target.files[0];
  if (!f) return;
  const cov = await compressImageFile(f, 800, 0.72);
  socket.emit("profile:save", { phone: me.phone, name: me.name, bio: me.bio, avatar: me.avatar, cover: cov });
};

document.getElementById("saveProfileBtn").onclick = async () => {
  const box = document.getElementById("profileSaveNotice");
  box.style.display = "block";
  box.style.background = "rgba(139,92,246,0.25)";
  box.style.color = "var(--yellow)";
  box.textContent = "⏳ সেভ হচ্ছে...";

  try {
    const avFile = document.getElementById("editAvFile").files && document.getElementById("editAvFile").files[0];
    const covFile = document.getElementById("editCovFile").files && document.getElementById("editCovFile").files[0];
    const avB64 = avFile ? await compressImageFile(avFile, 480, 0.72) : "";
    const covB64 = covFile ? await compressImageFile(covFile, 800, 0.72) : "";

    socket.emit("profile:save", {
      phone: me.phone,
      name: document.getElementById("editNameInp").value,
      bio: document.getElementById("editBioInp").value,
      avatar: avB64 || me.avatar,
      cover: covB64 || me.cover
    });
  } catch (err) {
    box.style.background = "rgba(239,68,68,0.25)";
    box.style.color = "#fecaca";
    box.textContent = `❌ সেভ হয় নাই: ${err.message}`;
  }
};

socket.on("profile:result", ({ ok, message, reason }) => {
  const box = document.getElementById("profileSaveNotice");
  box.style.display = "block";
  if (ok) {
    box.style.background = "rgba(34,197,94,0.2)";
    box.style.color = "#bbf7d0";
    box.textContent = `✅ সেভ হইছে: ${message}`;
  } else {
    box.style.background = "rgba(239,68,68,0.25)";
    box.style.color = "#fecaca";
    box.textContent = `❌ সেভ হয় নাই: ${reason}`;
  }
});

// মেসেজ স্ট্যাটাস, ইনবক্স ও গ্রুপে তাৎক্ষণিক ডেলিভারি
function markText(s) {
  if (s === "failed") return "• (যায় নাই)";
  if (s === "sent") return "✓";
  if (s === "delivered") return "✓✓";
  if (s === "seen") return "◯ ✓✓";
  return "✓";
}

socket.on("msg:seenUpdate", ({ peerPhone }) => {
  if (me && me.messages && me.messages[peerPhone]) {
    me.messages[peerPhone].forEach((m) => {
      if (m.from === me.phone) m.status = "seen";
    });
    if (activePeerPhone === peerPhone) renderChatBody();
  }
});

window.openChat = async (peerPhone) => {
  activePeerPhone = peerPhone;
  activeGroupId = null;
  socket.emit("chat:activePeer", { myPhone: me.phone, peerPhone });

  document.getElementById("chatScreen").classList.add("open");
  const cached = peerMetaCache.get(peerPhone);
  document.getElementById("chatTopName").textContent = cached ? cached.name : peerPhone;
  document.getElementById("chatTopSub").textContent = cached ? formatPresenceText(cached) : "লোড হচ্ছে...";
  const av = document.getElementById("chatTopAv");
  if (cached && cached.avatar) { av.style.backgroundImage = `url("${cached.avatar}")`; av.textContent = ""; }
  else { av.style.backgroundImage = "none"; av.textContent = initials(cached ? cached.name : peerPhone); }

  const user = await fetchPeerCached(peerPhone);
  activePeerUser = user;
  document.getElementById("chatTopName").textContent = user.name;
  document.getElementById("chatTopSub").textContent = formatPresenceText(user);
  if (user.avatar) { av.style.backgroundImage = `url("${user.avatar}")`; av.textContent = ""; }

  document.getElementById("chatBody").style.backgroundImage = settingsChatBg ? `url("${settingsChatBg}")` : "none";
  renderChatBody();
};

document.getElementById("chatTopUserBtn").onclick = () => {
  if (activePeerPhone) openPeerProfile(activePeerPhone);
};

function renderChatBody() {
  if (!activePeerPhone || !me) return;
  const msgs = (me.messages && me.messages[activePeerPhone]) || [];
  const body = document.getElementById("chatBody");
  body.innerHTML = msgs.map((m) => {
    if (m.isCallLog) {
      return `<div class="msg-item call-log">${m.text} • ${m.time || ""}</div>`;
    }
    const isOut = m.from === me.phone;
    return `
      <div class="msg-item ${isOut ? "out" : "in"}">
        ${m.image ? `<img src="${m.image}" style="max-width:210px; border-radius:10px; display:block; margin-bottom:${m.text ? '6px' : '0'};" />` : ""}
        ${m.text ? `<div>${m.text}</div>` : ""}
        <div class="msg-st">${m.time || ""} ${isOut ? markText(m.status) : ""}</div>
      </div>`;
  }).join("");
  body.scrollTop = body.scrollHeight;
}

function renderGroupMessages(grp) {
  if (!grp) return;
  const body = document.getElementById("chatBody");
  const list = Array.isArray(grp.messages) ? grp.messages : [];
  body.innerHTML = list.map((m) => `
    <div class="msg-item ${m.from === me.phone ? "out" : "in"}">
      <div style="font-size:10.5px; color:var(--yellow); font-weight:700;">${m.fromName}</div>
      <div>${m.text}</div>
      <div class="msg-st">${m.time || ""}</div>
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
  const inp = document.getElementById("chatMsgInput");
  const text = inp.value.trim();
  if (!text) return;

  if (activeGroupId) {
    const grp = myGroups.find((x) => x.id === activeGroupId);
    const tempId = `gtm_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    const nowTime = new Date().toLocaleTimeString("bn-BD", { hour: "2-digit", minute: "2-digit" });
    if (grp) {
      if (!Array.isArray(grp.messages)) grp.messages = [];
      grp.messages.push({ id: tempId, tempId, from: me.phone, fromName: me.name, text, time: nowTime });
      renderGroupMessages(grp);
    }
    socket.emit("group:msg", { tempId, groupId: activeGroupId, fromPhone: me.phone, text });
    inp.value = "";
    return;
  }

  if (!activePeerPhone) return;
  const tempId = `tm_${Date.now()}`;
  const nowTime = new Date().toLocaleTimeString("bn-BD", { hour: "2-digit", minute: "2-digit" });
  if (!me.messages) me.messages = {};
  if (!me.messages[activePeerPhone]) me.messages[activePeerPhone] = [];
  me.messages[activePeerPhone].push({ id: tempId, tempId, from: me.phone, to: activePeerPhone, text, time: nowTime, status: "sent" });
  renderChatBody();
  socket.emit("msg:send", { tempId, fromPhone: me.phone, toPhone: activePeerPhone, text });
  inp.value = "";
};

document.getElementById("chatMsgInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    document.getElementById("chatSendBtn").click();
  }
});

async function sendGalleryImage(file) {
  if (!file || !activePeerPhone) return;
  const b64 = await compressImageFile(file, 720, 0.75);
  const tempId = `img_${Date.now()}`;
  socket.emit("msg:send", { tempId, fromPhone: me.phone, toPhone: activePeerPhone, text: "", image: b64 });
}
document.getElementById("chatGallerySendBtn").onclick = () => document.getElementById("chatGalleryFile").click();
document.getElementById("chatBarPhotoBtn").onclick = () => document.getElementById("chatGalleryFile").click();
document.getElementById("chatGalleryFile").onchange = (e) => {
  if (e.target.files && e.target.files[0]) sendGalleryImage(e.target.files[0]);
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
  socket.emit("chat:activePeer", { myPhone: me.phone, peerPhone: null });
  document.getElementById("chatScreen").classList.remove("open");
  activePeerPhone = null;
  activeGroupId = null;
};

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
  document.getElementById("chatBody").style.backgroundImage = settingsChatBg ? `url("${settingsChatBg}")` : "none";
  renderGroupMessages(g);
};

socket.on("group:msgNew", ({ groupId, msg }) => {
  const g = myGroups.find((x) => x.id === groupId);
  if (!g) return;
  if (!Array.isArray(g.messages)) g.messages = [];
  const dupIdx = g.messages.findIndex((x) => x.id === msg.id || (msg.tempId && x.tempId === msg.tempId));
  if (dupIdx >= 0) {
    g.messages[dupIdx] = msg;
  } else {
    g.messages.push(msg);
  }
  if (activeGroupId === groupId) {
    renderGroupMessages(g);
  }
});

window.runGroupSession = async (groupId, mode) => {
  const g = myGroups.find((x) => x.id === groupId);
  if (!g) return;
  try {
    mediaStream = mode === "screen" && navigator.mediaDevices.getDisplayMedia
      ? await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
      : await navigator.mediaDevices.getUserMedia({ audio: true, video: mode === "video" });
    openCallScreenUI({ mode: "video", peerName: `${g.name} (${mode})`, status: "গ্রুপ সেশন চালু আছে" });
    document.getElementById("localVid").srcObject = mediaStream;
    socket.emit("group:callSignal", { groupId, fromPhone: me.phone, mode, signalType: "joined" });
  } catch (_) {
    toast("ক্যামেরা/মাইক বা স্ক্রিন শেয়ার পারমিশন দিন।", true);
  }
};

function openCallScreenUI({ mode, peerName, peerAvatar, status }) {
  activeCallType = mode;
  const modal = document.getElementById("callModal");
  modal.classList.add("open");
  modal.classList.toggle("video-mode", mode === "video");

  document.getElementById("audioStage").style.display = mode === "audio" ? "flex" : "none";
  document.getElementById("videoStage").style.display = mode === "video" ? "flex" : "none";
  document.getElementById("audioSpkBox").style.display = mode === "audio" ? "flex" : "none";
  document.getElementById("vidCamSwitchBox").style.display = mode === "video" ? "flex" : "none";
  document.getElementById("vidCamToggleBox").style.display = mode === "video" ? "flex" : "none";

  document.getElementById("callAudioName").textContent = peerName;
  document.getElementById("callAudioStatus").textContent = status;
  document.getElementById("callVidPeerName").textContent = peerName;
  document.getElementById("callVidStatus").textContent = status;

  const av = document.getElementById("callAudioAv");
  if (peerAvatar) { av.style.backgroundImage = `url("${peerAvatar}")`; av.textContent = ""; }
  else { av.style.backgroundImage = "none"; av.textContent = initials(peerName); }
}

function startCallTimer() {
  stopCallTimer();
  callSeconds = 0;
  callTimer = setInterval(() => {
    callSeconds += 1;
    const mm = String(Math.floor(callSeconds / 60)).padStart(2, "0");
    const ss = String(callSeconds % 60).padStart(2, "0");
    document.getElementById("callDurationLbl").textContent = `${mm}:${ss}`;
  }, 1000);
}

function stopCallTimer() {
  if (callTimer) { clearInterval(callTimer); callTimer = null; }
}

function attachRemoteStream(stream) {
  const rv = document.getElementById("remoteVid");
  const ra = document.getElementById("remoteAudio");
  if (rv) {
    rv.srcObject = stream;
    rv.muted = false;
    rv.play().catch(() => {});
  }
  if (ra) {
    ra.srcObject = stream;
    ra.muted = false;
    ra.volume = 1.0;
    ra.play().catch(() => {});
  }
}

async function initCallPeer(callType, face = "user") {
  mediaStream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    video: callType === "video" ? { facingMode: face } : false
  });
  document.getElementById("localVid").srcObject = mediaStream;
  pc = new RTCPeerConnection({
    iceServers: [
      { urls: "stun:stun.l.google.com:19302" },
      { urls: "stun:stun1.l.google.com:19302" }
    ]
  });
  mediaStream.getTracks().forEach((t) => pc.addTrack(t, mediaStream));
  pc.ontrack = (ev) => {
    if (ev.streams && ev.streams[0]) attachRemoteStream(ev.streams[0]);
  };
}

window.makeCall = async (toPhone, callType) => {
  try {
    await initCallPeer(callType, facingMode);
    pc.peerPhone = toPhone;
    const cached = peerMetaCache.get(toPhone);
    openCallScreenUI({
      mode: callType,
      peerName: cached ? cached.name : toPhone,
      peerAvatar: cached ? cached.avatar : "",
      status: "Calling..."
    });
    document.getElementById("acceptCallBtn").style.display = "none";

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    pc.onicecandidate = (ev) => { if (ev.candidate) socket.emit("call:ice", { toPhone, candidate: ev.candidate }); };
    socket.emit("call:start", { fromPhone: me.phone, toPhone, callType, offer });
  } catch (_) {
    toast("মাইক্রোফোন বা ক্যামেরা পারমিশন দিন।", true);
  }
};

socket.on("call:ringing", ({ fromPhone, fromName, fromAvatar, callType, offer }) => {
  incomingOfferData = { fromPhone, callType, offer };
  showShutterNotification(fromName || fromPhone, callType === "video" ? "🎥 ইনকামিং ভিডিও কল..." : "📞 ইনকামিং অডিও কল...");
  openCallScreenUI({
    mode: callType,
    peerName: fromName || fromPhone,
    peerAvatar: fromAvatar || "",
    status: callType === "video" ? "ইনকামিং ভিডিও কল..." : "ইনকামিং অডিও কল..."
  });
  document.getElementById("acceptCallBtn").style.display = "block";
});

document.getElementById("acceptCallBtn").onclick = async () => {
  if (!incomingOfferData) return;
  const { fromPhone, callType, offer } = incomingOfferData;
  document.getElementById("acceptCallBtn").style.display = "none";
  await initCallPeer(callType, facingMode);
  pc.peerPhone = fromPhone;
  pc.onicecandidate = (ev) => { if (ev.candidate) socket.emit("call:ice", { toPhone: fromPhone, candidate: ev.candidate }); };
  await pc.setRemoteDescription(new RTCSessionDescription(offer));
  const answer = await pc.createAnswer();
  await pc.setLocalDescription(answer);
  socket.emit("call:accept", { toPhone: fromPhone, answer });
  document.getElementById("callAudioStatus").textContent = "Connected";
  document.getElementById("callVidStatus").textContent = "Connected";
  startCallTimer();
};

socket.on("call:accepted", async ({ answer }) => {
  if (pc) {
    await pc.setRemoteDescription(new RTCSessionDescription(answer));
    document.getElementById("callAudioStatus").textContent = "Connected";
    document.getElementById("callVidStatus").textContent = "Connected";
    startCallTimer();
  }
});

socket.on("call:ice", async ({ candidate }) => {
  if (pc && candidate) await pc.addIceCandidate(new RTCIceCandidate(candidate));
});

function stopCallUI(recordLog = true) {
  stopCallTimer();
  const peer = pc && pc.peerPhone ? pc.peerPhone : (incomingOfferData && incomingOfferData.fromPhone);
  if (recordLog && peer) {
    const label = activeCallType === "video" ? "🎥 ভিডিও কল" : "📞 অডিও কল";
    const durText = callSeconds > 0 ? `${callSeconds} সেকেন্ড কথা হয়েছে` : "কল সমাপ্ত";
    socket.emit("call:log", { fromPhone: me.phone, toPhone: peer, callType: activeCallType, summary: `${label} • ${durText}` });
  }
  if (mediaStream) mediaStream.getTracks().forEach((t) => t.stop());
  if (pc) pc.close();
  const ra = document.getElementById("remoteAudio");
  const rv = document.getElementById("remoteVid");
  if (ra) ra.srcObject = null;
  if (rv) rv.srcObject = null;
  mediaStream = null; pc = null; incomingOfferData = null; micMuted = false; camOff = false;
  document.getElementById("callModal").classList.remove("open", "video-mode");
}

document.getElementById("hangupCallBtn").onclick = () => {
  if (pc && pc.peerPhone) socket.emit("call:end", { toPhone: pc.peerPhone });
  stopCallUI(true);
};
socket.on("call:ended", () => stopCallUI(true));

document.getElementById("toggleMicBtn").onclick = () => {
  if (!mediaStream) return;
  micMuted = !micMuted;
  mediaStream.getAudioTracks().forEach((t) => { t.enabled = !micMuted; });
  document.getElementById("micLabel").textContent = micMuted ? "Muted" : "Mic On";
  document.getElementById("toggleMicBtn").classList.toggle("active-opt", micMuted);
};

document.getElementById("toggleSpkBtn").onclick = () => {
  const rv = document.getElementById("remoteVid");
  const ra = document.getElementById("remoteAudio");
  const nextMuted = !ra.muted;
  ra.muted = nextMuted;
  rv.muted = nextMuted;
  document.getElementById("spkLabel").textContent = nextMuted ? "Earpiece" : "Speaker";
  document.getElementById("toggleSpkBtn").classList.toggle("active-opt", !nextMuted);
};

document.getElementById("toggleCamBtn").onclick = () => {
  if (!mediaStream) return;
  camOff = !camOff;
  mediaStream.getVideoTracks().forEach((t) => { t.enabled = !camOff; });
  document.getElementById("camLabel").textContent = camOff ? "Cam Off" : "Cam On";
  document.getElementById("toggleCamBtn").classList.toggle("active-opt", camOff);
};

document.getElementById("switchCamBtn").onclick = async () => {
  if (!pc || !pc.peerPhone) return;
  facingMode = facingMode === "user" ? "environment" : "user";
  if (mediaStream) mediaStream.getTracks().forEach((t) => t.stop());
  mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: { facingMode } });
  document.getElementById("localVid").srcObject = mediaStream;
  const sender = pc.getSenders().find((s) => s.track && s.track.kind === "video");
  const newTrack = mediaStream.getVideoTracks()[0];
  if (sender && newTrack) sender.replaceTrack(newTrack);
};

document.getElementById("chatCallAudioBtn").onclick = () => activePeerPhone && makeCall(activePeerPhone, "audio");
document.getElementById("chatCallVideoBtn").onclick = () => activePeerPhone && makeCall(activePeerPhone, "video");

function switchPage(pageId) {
  document.querySelectorAll(".top-tab-btn").forEach((b) => b.classList.toggle("active", b.dataset.page === pageId));
  document.querySelectorAll(".page").forEach((p) => p.classList.toggle("active", p.id === pageId));
}
document.querySelectorAll(".top-tab-btn").forEach((btn) => { btn.onclick = () => switchPage(btn.dataset.page); });
document.getElementById("topProfileAv").onclick = () => switchPage("page-me");
document.getElementById("meBackToChatBtn").onclick = () => switchPage("page-chats");
document.getElementById("dockAddBtn").onclick = () => { switchPage("page-contacts"); document.getElementById("searchUserInput").focus(); };
document.getElementById("dockSearchBtn").onclick = () => { switchPage("page-contacts"); document.getElementById("searchUserInput").focus(); };
document.getElementById("newContactsRow").onclick = () => document.getElementById("searchUserInput").focus();
document.getElementById("newGroupRow").onclick = () => switchPage("page-rooms");
document.getElementById("shareRow").onclick = () => {
  const link = `${window.location.origin}/?ref=${me.code}`;
  navigator.clipboard?.writeText(link);
  toast("রেফারেল লিংক কপি হয়েছে।");
};
function clearSavedSessionAndReload() {
  localStorage.removeItem(SAVED_PHONE_KEY);
  sessionStorage.removeItem(SESSION_PHONE_KEY);
  location.reload();
}
document.getElementById("switchAccRow").onclick = clearSavedSessionAndReload;
document.getElementById("logoutRow").onclick = clearSavedSessionAndReload;
