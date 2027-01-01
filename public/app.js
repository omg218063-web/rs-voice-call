const STORAGE_KEY = "rs_voice_call_state_v1";

const defaultState = {
  name: "Rs Rana",
  familyCode: "580525",
  phone: "01951639460",
  bio: "ফ্যামিলি ভয়েস, ভিডিও ও চ্যাট কানেক্ট—সবসময় আপনজনদের সাথে যুক্ত।",
  avatarSrc: "",
  coverSrc: "",
  bgSrc: "",
  mediaNote: "",
  profileLocked: false,
  premiumActive: true,
  dialValue: "01951639460",
  callLogs: [
    { target: "01951639460", type: "ভয়েস কল", time: "আজ" },
    { target: "580525", type: "ফ্যামিলি কোড কল", time: "আজ" }
  ],
  messages: []
};

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...defaultState };
    return { ...defaultState, ...JSON.parse(raw) };
  } catch {
    return { ...defaultState };
  }
}

let state = loadState();

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function getInitials(name) {
  const parts = (name || "RR").trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

function renderProfile() {
  document.getElementById("topFamilyCode").textContent = state.familyCode;
  document.getElementById("profileCodeText").textContent = state.familyCode;
  document.getElementById("profileNameText").textContent = state.name;
  document.getElementById("profilePhoneText").textContent = state.phone;
  document.getElementById("profileBioText").textContent =
    state.bio + (state.mediaNote ? ` | 🎬 ${state.mediaNote}` : "");

  const avatarEl = document.getElementById("profileAvatarBox");
  if (state.avatarSrc) {
    avatarEl.style.backgroundImage = `url("${state.avatarSrc}")`;
    avatarEl.textContent = "";
  } else {
    avatarEl.style.backgroundImage = "none";
    avatarEl.textContent = getInitials(state.name);
  }

  const coverEl = document.getElementById("profileCoverBox");
  if (state.coverSrc) {
    coverEl.style.backgroundImage = `url("${state.coverSrc}")`;
  } else {
    coverEl.style.backgroundImage = "linear-gradient(135deg, #122854, #0b1326)";
  }

  if (state.bgSrc) {
    document.body.style.backgroundImage = `url("${state.bgSrc}")`;
  } else {
    document.body.style.backgroundImage = "none";
  }

  const lockBadge = document.getElementById("lockStatusBadge");
  lockBadge.textContent = state.profileLocked ? "🔒 প্রোফাইল লকড" : "🔓 প্রোফাইল আনলকড";

  const premiumBadge = document.getElementById("premiumBadge");
  premiumBadge.style.display = state.premiumActive ? "inline-block" : "none";

  document.getElementById("inputName").value = state.name;
  document.getElementById("inputBio").value = state.bio;
  document.getElementById("inputAvatarUrl").value = state.avatarSrc.startsWith("data:") ? "" : state.avatarSrc;
  document.getElementById("inputCoverUrl").value = state.coverSrc.startsWith("data:") ? "" : state.coverSrc;
  document.getElementById("inputBgUrl").value = state.bgSrc.startsWith("data:") ? "" : state.bgSrc;
  document.getElementById("inputMediaNote").value = state.mediaNote;
  document.getElementById("inputProfileLock").checked = state.profileLocked;
  document.getElementById("inputPremiumMode").checked = state.premiumActive;
}

function renderDialAndLogs() {
  document.getElementById("dialDisplayText").textContent = state.dialValue || "";
  const listEl = document.getElementById("callLogList");
  if (!state.callLogs.length) {
    listEl.innerHTML = `<p class="muted">কোনো কল হিস্টোরি নেই।</p>`;
    return;
  }
  listEl.innerHTML = state.callLogs
    .map(
      (item) => `
      <div class="call-log-item">
        <div>
          <strong>${item.target}</strong>
          <div class="muted" style="font-size: 11px;">${item.type} • ${item.time}</div>
        </div>
        <button class="pill-btn" onclick="quickDial('${item.target}')">কল দিন</button>
      </div>`
    )
    .join("");
}

window.quickDial = function (num) {
  state.dialValue = num;
  saveState();
  renderDialAndLogs();
  triggerCall("ভয়েস কল");
};

function renderMessages() {
  const box = document.getElementById("chatMessages");
  if (!state.messages.length) {
    box.innerHTML = `<div class="muted">এখনো কোনো মেসেজ নেই। নিচে লিখে পাঠান।</div>`;
    return;
  }
  box.innerHTML = state.messages
    .map((m) => `<div class="msg-row"><strong>${m.sender}:</strong> ${m.text}</div>`)
    .join("");
  box.scrollTop = box.scrollHeight;
}

function readFileAsDataUrl(fileInput, callback) {
  const file = fileInput.files && fileInput.files[0];
  if (!file) return callback(null);
  const reader = new FileReader();
  reader.onload = () => callback(reader.result);
  reader.readAsDataURL(file);
}

// নেভিগেশন
document.querySelectorAll(".nav-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".nav-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    const targetId = btn.dataset.page;
    document.querySelectorAll(".page").forEach((p) => p.classList.remove("active"));
    document.getElementById(targetId).classList.add("active");
  });
});

// ডায়াল প্যাড কী
const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "#"];
const keypadGrid = document.getElementById("keypadGrid");
keys.forEach((k) => {
  const b = document.createElement("button");
  b.className = "key-btn";
  b.textContent = k;
  b.addEventListener("click", () => {
    state.dialValue = (state.dialValue || "") + k;
    saveState();
    renderDialAndLogs();
  });
  keypadGrid.appendChild(b);
});

document.getElementById("backspaceBtn").addEventListener("click", () => {
  state.dialValue = (state.dialValue || "").slice(0, -1);
  saveState();
  renderDialAndLogs();
});

function triggerCall(callType) {
  const target = (state.dialValue || state.familyCode).trim();
  if (!target) return;
  state.callLogs.unshift({
    target,
    type: callType,
    time: new Date().toLocaleTimeString("bn-BD", { hour: "2-digit", minute: "2-digit" })
  });
  saveState();
  renderDialAndLogs();
  document.getElementById("activeCallBanner").style.display = "block";
  document.getElementById("activeCallStatus").textContent = `${callType} চলছে — ${target}`;
}

document.getElementById("startAudioCallBtn").addEventListener("click", () => triggerCall("ভয়েস কল"));
document.getElementById("startVideoCallBtn").addEventListener("click", () => triggerCall("ভিডিও কল"));
document.getElementById("startScreenShareBtn").addEventListener("click", () => triggerCall("স্ক্রিন শেয়ার"));
document.getElementById("endCallBtn").addEventListener("click", () => {
  document.getElementById("activeCallBanner").style.display = "none";
});

// কোড সার্চ
document.getElementById("searchCodeBtn").addEventListener("click", () => {
  const code = document.getElementById("searchCodeInput").value.trim();
  const resultBox = document.getElementById("searchResultBox");
  if (!code) {
    resultBox.innerHTML = `<p class="error-text">কোডটা ভুল, আপনি সঠিক কোড দেন।</p>`;
    return;
  }
  if (code === state.familyCode) {
    resultBox.innerHTML = `
      <div class="call-log-item">
        <div>
          <strong>${state.name}</strong>
          <div class="muted">কোড: ${state.familyCode} • ${state.profileLocked ? "🔒 লকড" : "🔓 খোলা"}</div>
        </div>
        <button class="pill-btn" onclick="quickDial('${state.phone}')">কল দিন</button>
      </div>`;
  } else {
    resultBox.innerHTML = `<p class="muted">কোড "${code}" সার্চ করা হয়েছে। ফ্যামিলি সদস্য যুক্ত হলে এখানে দেখাবে।</p>`;
  }
});

// চ্যাট
document.getElementById("sendChatBtn").addEventListener("click", () => {
  const input = document.getElementById("chatInput");
  const text = input.value.trim();
  if (!text) return;
  state.messages.push({ sender: state.name, text });
  input.value = "";
  saveState();
  renderMessages();
});

// প্রোফাইল সেটিংস ও লক
document.getElementById("toggleSettingsBtn").addEventListener("click", () => {
  document.getElementById("profileSettingsPanel").classList.toggle("open");
});

document.getElementById("toggleLockBtn").addEventListener("click", () => {
  state.profileLocked = !state.profileLocked;
  saveState();
  renderProfile();
});

document.getElementById("saveProfileSettingsBtn").addEventListener("click", () => {
  const newName = document.getElementById("inputName").value.trim();
  const newBio = document.getElementById("inputBio").value.trim();
  const avatarUrl = document.getElementById("inputAvatarUrl").value.trim();
  const coverUrl = document.getElementById("inputCoverUrl").value.trim();
  const bgUrl = document.getElementById("inputBgUrl").value.trim();
  const mediaNote = document.getElementById("inputMediaNote").value.trim();

  if (newName) state.name = newName;
  state.bio = newBio;
  state.mediaNote = mediaNote;
  state.profileLocked = document.getElementById("inputProfileLock").checked;
  state.premiumActive = document.getElementById("inputPremiumMode").checked;

  readFileAsDataUrl(document.getElementById("inputAvatarFile"), (avatarData) => {
    if (avatarData) state.avatarSrc = avatarData;
    else if (avatarUrl) state.avatarSrc = avatarUrl;

    readFileAsDataUrl(document.getElementById("inputCoverFile"), (coverData) => {
      if (coverData) state.coverSrc = coverData;
      else if (coverUrl) state.coverSrc = coverUrl;

      readFileAsDataUrl(document.getElementById("inputBgFile"), (bgData) => {
        if (bgData) state.bgSrc = bgData;
        else if (bgUrl) state.bgSrc = bgUrl;

        saveState();
        renderProfile();
        document.getElementById("profileSettingsPanel").classList.remove("open");
      });
    });
  });
});

document.getElementById("resetBgBtn").addEventListener("click", () => {
  state.avatarSrc = "";
  state.coverSrc = "";
  state.bgSrc = "";
  state.mediaNote = "";
  saveState();
  renderProfile();
});

document.getElementById("ringtoneBtn").addEventListener("click", () => {
  alert("রিংটোন সিস্টেম সক্রিয় আছে।");
});

document.getElementById("logoutBtn").addEventListener("click", () => {
  alert("লগআউট সম্পন্ন হয়েছে।");
});

renderProfile();
renderDialAndLogs();
renderMessages();
