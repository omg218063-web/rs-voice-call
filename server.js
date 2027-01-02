const fs = require("fs");
const path = require("path");
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, "data");
const STORE_FILE = path.join(DATA_DIR, "store.json");

app.use(express.json({ limit: "35mb" }));
app.use(express.static(path.join(__dirname, "public")));

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const users = new Map();
const socketsByPhone = new Map();
const activeChatByPhone = new Map();
const groups = new Map();
let stories = [];

function loadPersistedData() {
  if (!fs.existsSync(STORE_FILE)) return;
  try {
    const raw = fs.readFileSync(STORE_FILE, "utf8");
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed.users)) {
      parsed.users.forEach((u) => {
        if (u && u.phone) {
          users.set(u.phone, {
            ...u,
            friends: Array.isArray(u.friends) ? u.friends : [],
            incomingRequests: Array.isArray(u.incomingRequests) ? u.incomingRequests : [],
            outgoingRequests: Array.isArray(u.outgoingRequests) ? u.outgoingRequests : [],
            messages: u.messages && typeof u.messages === "object" ? u.messages : {}
          });
        }
      });
    }
    if (Array.isArray(parsed.groups)) {
      parsed.groups.forEach((g) => {
        if (g && g.id) {
          groups.set(g.id, {
            ...g,
            members: Array.isArray(g.members) ? g.members : [],
            messages: Array.isArray(g.messages) ? g.messages : []
          });
        }
      });
    }
    if (Array.isArray(parsed.stories)) {
      stories = parsed.stories.slice(-40).map((s) => ({
        ...s,
        likes: Array.isArray(s.likes) ? s.likes : [],
        comments: Array.isArray(s.comments) ? s.comments : []
      }));
    }
  } catch (err) {
    console.error("Failed to load persisted store:", err.message);
  }
}

let saveTimer = null;
function savePersistedData() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      const payload = {
        users: [...users.values()],
        groups: [...groups.values()],
        stories: stories.slice(-40)
      };
      fs.writeFileSync(STORE_FILE, JSON.stringify(payload), "utf8");
    } catch (err) {
      console.error("Failed to save persisted store:", err.message);
    }
  }, 80);
}

loadPersistedData();

function makeCode() {
  let code = String(Math.floor(100000 + Math.random() * 900000));
  while ([...users.values()].some((u) => u.code === code)) {
    code = String(Math.floor(100000 + Math.random() * 900000));
  }
  return code;
}

function publicUser(u) {
  if (!u) return null;
  const { password, ...safe } = u;
  return {
    ...safe,
    online: socketsByPhone.has(u.phone)
  };
}

function getVisibleStories(viewerPhone) {
  const viewer = users.get(viewerPhone);
  if (!viewer) return [];
  const allowed = new Set([viewerPhone, ...(viewer.friends || [])]);
  return stories.filter((s) => allowed.has(s.ownerPhone)).slice().reverse();
}

function emitStoriesToRelevant(ownerPhone) {
  const owner = users.get(ownerPhone);
  if (!owner) return;
  const targets = new Set([ownerPhone, ...(owner.friends || [])]);
  targets.forEach((p) => {
    const sid = socketsByPhone.get(p);
    if (sid) io.to(sid).emit("stories:sync", getVisibleStories(p));
  });
}

function emitGroupsToMember(phone) {
  const sid = socketsByPhone.get(phone);
  if (!sid) return;
  const list = [...groups.values()].filter((g) => g.members.includes(phone));
  io.to(sid).emit("groups:sync", list);
}

app.post("/api/register", (req, res) => {
  const { name, phone, password, referredBy } = req.body || {};
  const n = (name || "").trim();
  const p = (phone || "").trim();
  const pw = (password || "").trim();

  if (!n || !p || !pw) {
    return res.status(400).json({ error: "নাম, ফোন নম্বর ও পাসওয়ার্ড সবগুলো দিন।" });
  }
  if (users.has(p)) {
    return res.status(409).json({ error: `এই নম্বর (${p}) দিয়ে আগেই অ্যাকাউন্ট আছে। লগইন করুন।` });
  }

  const u = {
    name: n,
    phone: p,
    password: pw,
    code: makeCode(),
    referredBy: (referredBy || "").trim(),
    bio: "",
    avatar: "",
    cover: "",
    lastSeen: Date.now(),
    friends: [],
    incomingRequests: [],
    outgoingRequests: [],
    messages: {}
  };

  users.set(p, u);
  savePersistedData();
  return res.json({ user: publicUser(u) });
});

app.post("/api/login", (req, res) => {
  const { phone, password } = req.body || {};
  const u = users.get((phone || "").trim());
  if (!u || u.password !== (password || "").trim()) {
    return res.status(401).json({ error: "ফোন নম্বর বা পাসওয়ার্ড ভুল হয়েছে। সঠিক তথ্য দিন।" });
  }
  u.lastSeen = Date.now();
  savePersistedData();
  return res.json({ user: publicUser(u) });
});

app.get("/api/search", (req, res) => {
  const q = (req.query.q || "").trim();
  if (!q) {
    return res.status(400).json({ error: "ফোন নম্বর বা ৬ ডিজিটের কোড লিখুন।" });
  }
  const found = [...users.values()].find((u) => u.phone === q || u.code === q);
  if (!found) {
    return res.status(404).json({ error: `"${q}" নম্বর বা কোডে কোনো ইউজার পাওয়া যায়নি।` });
  }
  return res.json({ user: publicUser(found) });
});

io.on("connection", (socket) => {
  socket.on("auth:registerSocket", (phone) => {
    if (!phone || !users.has(phone)) return;
    socket.data.phone = phone;
    socketsByPhone.set(phone, socket.id);
    const u = users.get(phone);
    u.lastSeen = Date.now();
    savePersistedData();

    socket.emit("user:sync", publicUser(u));
    socket.emit("stories:sync", getVisibleStories(phone));
    emitGroupsToMember(phone);
  });

  socket.on("chat:activePeer", ({ myPhone, peerPhone }) => {
    if (!myPhone) return;
    if (peerPhone) {
      activeChatByPhone.set(myPhone, peerPhone);
      const meU = users.get(myPhone);
      const peerU = users.get(peerPhone);
      if (meU && peerU && peerU.messages && peerU.messages[myPhone]) {
        let changed = false;
        peerU.messages[myPhone].forEach((m) => {
          if (m.from === peerPhone && m.to === myPhone && m.status !== "seen") {
            m.status = "seen";
            changed = true;
          }
        });
        if (meU.messages && meU.messages[peerPhone]) {
          meU.messages[peerPhone].forEach((m) => {
            if (m.from === peerPhone && m.to === myPhone && m.status !== "seen") {
              m.status = "seen";
            }
          });
        }
        savePersistedData();
        const peerSock = socketsByPhone.get(peerPhone);
        if (changed && peerSock) {
          io.to(peerSock).emit("msg:seenUpdate", { peerPhone: myPhone });
        }
      }
    } else {
      activeChatByPhone.delete(myPhone);
    }
  });

  socket.on("profile:save", ({ phone, name, bio, avatar, cover }) => {
    const u = users.get(phone);
    if (!u) {
      socket.emit("profile:result", { ok: false, reason: "অ্যাকাউন্ট পাওয়া যায়নি। আবার লগইন করুন।" });
      return;
    }
    if (!name || !name.trim()) {
      socket.emit("profile:result", { ok: false, reason: "নাম খালি রাখা যাবে না।" });
      return;
    }

    u.name = name.trim();
    u.bio = (bio || "").trim();
    if (typeof avatar === "string" && avatar.length > 0) u.avatar = avatar;
    if (typeof cover === "string" && cover.length > 0) u.cover = cover;
    u.lastSeen = Date.now();
    savePersistedData();

    socket.emit("user:sync", publicUser(u));
    socket.emit("profile:result", { ok: true, message: "প্রোফাইল ছবি, কভার ও তথ্য সেভ হয়েছে।" });
  });

  socket.on("friend:sendReq", ({ fromPhone, targetPhone }) => {
    const fromU = users.get(fromPhone);
    const toU = users.get(targetPhone);
    if (!fromU || !toU) {
      socket.emit("system:alert", { type: "error", text: "রিকোয়েস্ট যায়নি: ইউজার পাওয়া যায়নি।" });
      return;
    }
    if (fromPhone === targetPhone) {
      socket.emit("system:alert", { type: "error", text: "নিজের নম্বরে রিকোয়েস্ট পাঠানো যায় না।" });
      return;
    }
    if (fromU.friends.includes(targetPhone)) {
      socket.emit("system:alert", { type: "info", text: `${toU.name} আগেই আপনার ফ্রেন্ড।` });
      return;
    }
    if (!fromU.outgoingRequests.includes(targetPhone)) fromU.outgoingRequests.push(targetPhone);
    if (!toU.incomingRequests.includes(fromPhone)) toU.incomingRequests.push(fromPhone);
    savePersistedData();

    socket.emit("user:sync", publicUser(fromU));
    socket.emit("system:alert", { type: "success", text: `${toU.name} (${targetPhone})-এর কাছে ফ্রেন্ড রিকোয়েস্ট পাঠানো হয়েছে।` });

    const tSock = socketsByPhone.get(targetPhone);
    if (tSock) {
      io.to(tSock).emit("user:sync", publicUser(toU));
      io.to(tSock).emit("system:alert", {
        type: "notify",
        title: "নতুন ফ্রেন্ড রিকোয়েস্ট",
        text: `${fromU.name} (${fromPhone}) আপনাকে ফ্রেন্ড রিকোয়েস্ট পাঠিয়েছে`
      });
    }
  });

  socket.on("friend:decideReq", ({ myPhone, requesterPhone, accept }) => {
    const me = users.get(myPhone);
    const reqU = users.get(requesterPhone);
    if (!me || !reqU) return;

    me.incomingRequests = me.incomingRequests.filter((p) => p !== requesterPhone);
    reqU.outgoingRequests = reqU.outgoingRequests.filter((p) => p !== myPhone);

    if (accept) {
      if (!me.friends.includes(requesterPhone)) me.friends.push(requesterPhone);
      if (!reqU.friends.includes(myPhone)) reqU.friends.push(myPhone);
    }
    savePersistedData();

    socket.emit("user:sync", publicUser(me));
    socket.emit("system:alert", {
      type: "info",
      text: accept ? `${reqU.name} এখন আপনার ফ্রেন্ড!` : `${reqU.name}-এর রিকোয়েস্ট বাতিল করা হয়েছে।`
    });

    const rSock = socketsByPhone.get(requesterPhone);
    if (rSock) {
      io.to(rSock).emit("user:sync", publicUser(reqU));
      io.to(rSock).emit("system:alert", {
        type: "notify",
        title: "ফ্রেন্ড রিকোয়েস্ট আপডেট",
        text: accept ? `${me.name} আপনার ফ্রেন্ড রিকোয়েস্ট এক্সেপ্ট করেছে!` : `${me.name} রিকোয়েস্ট বাতিল করেছে।`
      });
      emitStoriesToRelevant(requesterPhone);
    }
    emitStoriesToRelevant(myPhone);
  });

  socket.on("msg:send", ({ tempId, fromPhone, toPhone, text, image }) => {
    const sender = users.get(fromPhone);
    const receiver = users.get(toPhone);
    if (!sender || !receiver || !sender.friends.includes(toPhone)) {
      socket.emit("msg:status", { tempId, toPhone, status: "failed" });
      socket.emit("system:alert", { type: "error", text: "মেসেজ/ছবি যায়নি: আগে ফ্রেন্ড রিকোয়েস্ট এক্সেপ্ট করান।" });
      return;
    }

    const msgId = `m_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const time = new Date().toLocaleTimeString("bn-BD", { hour: "2-digit", minute: "2-digit" });
    const recSock = socketsByPhone.get(toPhone);
    const receiverInThisChat = activeChatByPhone.get(toPhone) === fromPhone;
    const status = receiverInThisChat ? "seen" : (recSock ? "delivered" : "sent");

    const msgObj = {
      id: msgId,
      tempId,
      from: fromPhone,
      to: toPhone,
      text: text || "",
      image: image || "",
      time,
      status
    };

    if (!sender.messages[toPhone]) sender.messages[toPhone] = [];
    if (!receiver.messages[fromPhone]) receiver.messages[fromPhone] = [];
    sender.messages[toPhone].push(msgObj);
    receiver.messages[fromPhone].push(msgObj);
    savePersistedData();

    socket.emit("msg:delivered", { peerPhone: toPhone, msg: msgObj });
    if (recSock) {
      io.to(recSock).emit("msg:incoming", { peerPhone: fromPhone, msg: msgObj });
      io.to(recSock).emit("system:alert", {
        type: "notify",
        title: sender.name,
        text: text ? text : "📷 একটি ছবি পাঠিয়েছেন"
      });
    }
  });

  socket.on("call:log", ({ fromPhone, toPhone, callType, summary }) => {
    const a = users.get(fromPhone);
    const b = users.get(toPhone);
    if (!a || !b) return;
    const time = new Date().toLocaleTimeString("bn-BD", { hour: "2-digit", minute: "2-digit" });
    const logMsg = {
      id: `cl_${Date.now()}`,
      from: fromPhone,
      to: toPhone,
      isCallLog: true,
      callType,
      text: summary,
      time,
      status: "seen"
    };
    if (!a.messages[toPhone]) a.messages[toPhone] = [];
    if (!b.messages[fromPhone]) b.messages[fromPhone] = [];
    a.messages[toPhone].push(logMsg);
    b.messages[fromPhone].push(logMsg);
    savePersistedData();

    socket.emit("msg:incoming", { peerPhone: toPhone, msg: logMsg });
    const bSock = socketsByPhone.get(toPhone);
    if (bSock) io.to(bSock).emit("msg:incoming", { peerPhone: fromPhone, msg: logMsg });
  });

  // ইমো-স্টাইল এক-ক্লিক হিস্ট্রি পোস্ট (ছবি/ভিডিও/অডিও + লাইক + কমেন্ট)
  socket.on("story:create", ({ id, ownerPhone, text, image, mediaData, mediaType, mediaName }) => {
    const owner = users.get(ownerPhone);
    if (!owner) return;
    const storyId = id || `st_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    const existingIdx = stories.findIndex((x) => x.id === storyId);
    const newStory = {
      id: storyId,
      ownerPhone,
      ownerName: owner.name,
      ownerAvatar: owner.avatar || "",
      text: (text || "").trim(),
      image: image || "",
      mediaData: mediaData || "",
      mediaType: mediaType || "",
      mediaName: mediaName || "",
      likes: existingIdx >= 0 ? (stories[existingIdx].likes || []) : [],
      comments: existingIdx >= 0 ? (stories[existingIdx].comments || []) : [],
      time: new Date().toLocaleTimeString("bn-BD", { hour: "2-digit", minute: "2-digit" }),
      createdAt: Date.now()
    };

    if (existingIdx >= 0) stories[existingIdx] = newStory;
    else stories.push(newStory);

    stories = stories.slice(-40);
    savePersistedData();
    emitStoriesToRelevant(ownerPhone);
    socket.emit("story:posted", { storyId });
  });

  socket.on("story:like", ({ storyId, actorPhone }) => {
    const st = stories.find((x) => x.id === storyId);
    if (!st || !users.has(actorPhone)) return;
    if (!Array.isArray(st.likes)) st.likes = [];
    const idx = st.likes.indexOf(actorPhone);
    if (idx >= 0) st.likes.splice(idx, 1);
    else st.likes.push(actorPhone);
    savePersistedData();
    emitStoriesToRelevant(st.ownerPhone);
  });

  socket.on("story:comment", ({ storyId, actorPhone, text }) => {
    const st = stories.find((x) => x.id === storyId);
    const actor = users.get(actorPhone);
    const clean = (text || "").trim();
    if (!st || !actor || !clean) return;
    if (!Array.isArray(st.comments)) st.comments = [];
    st.comments.push({
      id: `cmt_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      fromPhone: actorPhone,
      fromName: actor.name,
      text: clean,
      time: new Date().toLocaleTimeString("bn-BD", { hour: "2-digit", minute: "2-digit" })
    });
    savePersistedData();
    emitStoriesToRelevant(st.ownerPhone);
  });

  socket.on("group:create", ({ ownerPhone, name, memberPhones }) => {
    const gName = (name || "").trim();
    const owner = users.get(ownerPhone);
    if (!owner || !gName) {
      socket.emit("system:alert", { type: "error", text: "গ্রুপ তৈরি হয়নি: গ্রুপের নাম লিখুন।" });
      return;
    }

    const gId = `grp_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    const validMembers = [...new Set([ownerPhone, ...(memberPhones || [])])].filter((p) => users.has(p));
    const grp = {
      id: gId,
      name: gName,
      ownerPhone,
      members: validMembers,
      messages: []
    };
    groups.set(gId, grp);
    savePersistedData();

    validMembers.forEach((mPhone) => emitGroupsToMember(mPhone));
    socket.emit("system:alert", { type: "success", text: `গ্রুপ "${gName}" তৈরি হয়েছে।` });
  });

  socket.on("group:msg", ({ tempId, groupId, fromPhone, text }) => {
    const grp = groups.get(groupId);
    const sender = users.get(fromPhone);
    if (!grp || !sender || !grp.members.includes(fromPhone)) return;

    const msgObj = {
      id: `gm_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      tempId: tempId || "",
      from: fromPhone,
      fromName: sender.name,
      text,
      time: new Date().toLocaleTimeString("bn-BD", { hour: "2-digit", minute: "2-digit" })
    };
    grp.messages.push(msgObj);
    savePersistedData();
    grp.members.forEach((p) => {
      const sid = socketsByPhone.get(p);
      if (sid) io.to(sid).emit("group:msgNew", { groupId, msg: msgObj });
    });
  });

  socket.on("call:start", ({ fromPhone, toPhone, callType, offer }) => {
    const sender = users.get(fromPhone);
    const receiver = users.get(toPhone);
    if (!sender || !receiver) return;
    if (!sender.friends.includes(toPhone)) {
      socket.emit("system:alert", { type: "error", text: "আগে ফ্রেন্ড রিকোয়েস্ট এক্সেপ্ট করান।" });
      return;
    }
    const recSock = socketsByPhone.get(toPhone);
    if (!recSock) {
      socket.emit("system:alert", { type: "info", text: `${receiver.name} এখন অফলাইনে আছেন।` });
      return;
    }
    io.to(recSock).emit("call:ringing", {
      fromPhone,
      fromName: sender.name,
      fromAvatar: sender.avatar || "",
      callType,
      offer
    });
  });

  socket.on("call:accept", ({ toPhone, answer }) => {
    const s = socketsByPhone.get(toPhone);
    if (s) io.to(s).emit("call:accepted", { answer });
  });

  socket.on("call:ice", ({ toPhone, candidate }) => {
    const s = socketsByPhone.get(toPhone);
    if (s) io.to(s).emit("call:ice", { candidate });
  });

  socket.on("call:end", ({ toPhone }) => {
    const s = socketsByPhone.get(toPhone);
    if (s) io.to(s).emit("call:ended");
  });

  socket.on("group:callSignal", ({ groupId, fromPhone, mode, signalType }) => {
    const grp = groups.get(groupId);
    const sender = users.get(fromPhone);
    if (!grp || !sender) return;
    grp.members.forEach((p) => {
      if (p === fromPhone) return;
      const sid = socketsByPhone.get(p);
      if (sid) {
        io.to(sid).emit("group:callSignal", { groupId, fromPhone, fromName: sender.name, mode, signalType });
      }
    });
  });

  socket.on("disconnect", () => {
    const p = socket.data.phone;
    if (p) {
      socketsByPhone.delete(p);
      activeChatByPhone.delete(p);
      const u = users.get(p);
      if (u) {
        u.lastSeen = Date.now();
        savePersistedData();
      }
    }
  });
});

server.listen(PORT, () => {
  console.log(`RS Voice Call running on port ${PORT}`);
});
