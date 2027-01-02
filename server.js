const path = require("path");
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: "15mb" }));
app.use(express.static(path.join(__dirname, "public")));

const users = new Map();       // phone -> user record
const socketsByPhone = new Map(); // phone -> socket.id
const groups = new Map();      // groupId -> { id, name, ownerPhone, members: [], messages: [] }

function makeUniqueCode() {
  let code = String(Math.floor(100000 + Math.random() * 900000));
  while ([...users.values()].some((u) => u.code === code)) {
    code = String(Math.floor(100000 + Math.random() * 900000));
  }
  return code;
}

function cleanUser(u) {
  if (!u) return null;
  const { password, ...safe } = u;
  return safe;
}

function broadcastGroupsToUser(phone) {
  const sockId = socketsByPhone.get(phone);
  if (!sockId) return;
  const userGroups = [...groups.values()].filter((g) => g.members.includes(phone));
  io.to(sockId).emit("groups:sync", userGroups);
}

app.post("/api/register", (req, res) => {
  const { name, phone, password, referredBy } = req.body || {};
  const n = (name || "").trim();
  const p = (phone || "").trim();
  const pw = (password || "").trim();

  if (!n || !p || !pw) {
    return res.status(400).json({
      error: "নাম, ফোন নম্বর ও পাসওয়ার্ড সবগুলো পূরণ করতে হবে। (উদাহরণ: নাম: করিম, নম্বর: 01711000000)"
    });
  }
  if (users.has(p)) {
    return res.status(409).json({
      error: `এই নম্বর (${p}) দিয়ে আগেই অ্যাকাউন্ট খোলা আছে। লগইন ট্যাব থেকে লগইন করুন।`
    });
  }

  const record = {
    name: n,
    phone: p,
    password: pw,
    code: makeUniqueCode(),
    referredBy: (referredBy || "").trim(),
    bio: "",
    avatar: "",
    cover: "",
    friends: [],
    incomingRequests: [],
    outgoingRequests: [],
    messages: {}
  };

  users.set(p, record);
  return res.json({ user: cleanUser(record) });
});

app.post("/api/login", (req, res) => {
  const { phone, password } = req.body || {};
  const u = users.get((phone || "").trim());
  if (!u || u.password !== (password || "").trim()) {
    return res.status(401).json({
      error: "ফোন নম্বর বা পাসওয়ার্ড মেলেনি। সঠিক নম্বর ও পাসওয়ার্ড দিয়ে চেষ্টা করুন।"
    });
  }
  return res.json({ user: cleanUser(u) });
});

app.get("/api/search", (req, res) => {
  const q = (req.query.q || "").trim();
  if (!q) {
    return res.status(400).json({
      error: "সার্চ বক্স খালি। ফোন নম্বর বা ৬ ডিজিটের কোড লিখুন (উদাহরণ: 01711000000 বা 482910)।"
    });
  }
  const found = [...users.values()].find((u) => u.phone === q || u.code === q);
  if (!found) {
    return res.status(404).json({
      error: `"${q}" নম্বর বা কোডে কোনো রেজিস্টার্ড ইউজার পাওয়া যায়নি। ইউজার আগে রেজিস্ট্রেশন করেছে কি না যাচাই করুন।`
    });
  }
  return res.json({ user: cleanUser(found) });
});

io.on("connection", (socket) => {
  socket.on("auth:registerSocket", (phone) => {
    if (!phone || !users.has(phone)) return;
    socket.data.phone = phone;
    socketsByPhone.set(phone, socket.id);
    const u = users.get(phone);
    socket.emit("user:sync", cleanUser(u));
    broadcastGroupsToUser(phone);
  });

  // প্রোফাইল ও কভার সেভ (স্পষ্ট সাফল্য বা ব্যর্থতার কারণসহ)
  socket.on("profile:save", ({ phone, name, bio, avatar, cover }) => {
    const u = users.get(phone);
    if (!u) {
      socket.emit("profile:result", {
        ok: false,
        reason: "অ্যাকাউন্ট সেশন খুঁজে পাওয়া যায়নি। আবার লগইন করে চেষ্টা করুন।"
      });
      return;
    }
    if (!name || !name.trim()) {
      socket.emit("profile:result", {
        ok: false,
        reason: "নাম খালি রাখা যাবে না। (উদাহরণ: অন্তত ২ অক্ষরের নাম দিন, যেমন 'রানা')।"
      });
      return;
    }
    if (avatar && avatar.length > 9000000) {
      socket.emit("profile:result", {
        ok: false,
        reason: "প্রোফাইল ছবির ফাইল সাইজ অনেক বড়। ছোট সাইজের ছবি (২-৩ MB-এর কম) সিলেক্ট করুন।"
      });
      return;
    }
    if (cover && cover.length > 9000000) {
      socket.emit("profile:result", {
        ok: false,
        reason: "কভার ছবির ফাইল সাইজ অনেক বড়। ছোট সাইজের কভার ছবি সিলেক্ট করুন।"
      });
      return;
    }

    u.name = name.trim();
    u.bio = (bio || "").trim();
    if (typeof avatar === "string" && avatar) u.avatar = avatar;
    if (typeof cover === "string" && cover) u.cover = cover;

    socket.emit("user:sync", cleanUser(u));
    socket.emit("profile:result", {
      ok: true,
      message: "প্রোফাইল তথ্য, ছবি ও কভার সফলভাবে সেভ হয়েছে।"
    });
  });

  // ফ্রেন্ড রিকোয়েস্ট পাঠানো + নোটিফিকেশন সাউন্ড
  socket.on("friend:sendReq", ({ fromPhone, targetPhone }) => {
    const fromUser = users.get(fromPhone);
    const toUser = users.get(targetPhone);

    if (!fromUser || !toUser) {
      socket.emit("system:alert", {
        type: "error",
        text: "রিকোয়েস্ট পাঠানো যায়নি: প্রেরক বা প্রাপক অ্যাকাউন্ট পাওয়া যায়নি।"
      });
      return;
    }
    if (fromPhone === targetPhone) {
      socket.emit("system:alert", {
        type: "error",
        text: "নিজের নম্বরে ফ্রেন্ড রিকোয়েস্ট পাঠানো যায় না। অন্য ইউজারের নম্বর বা কোড দিন।"
      });
      return;
    }
    if (fromUser.friends.includes(targetPhone)) {
      socket.emit("system:alert", {
        type: "info",
        text: `${toUser.name} (${targetPhone}) ইতিমধ্যে আপনার ফ্রেন্ড লিস্টে আছেন।`
      });
      return;
    }

    if (!fromUser.outgoingRequests.includes(targetPhone)) {
      fromUser.outgoingRequests.push(targetPhone);
    }
    if (!toUser.incomingRequests.includes(fromPhone)) {
      toUser.incomingRequests.push(fromPhone);
    }

    socket.emit("user:sync", cleanUser(fromUser));
    socket.emit("system:alert", {
      type: "success",
      sound: "notify",
      text: `${toUser.name} (${targetPhone})-এর কাছে ফ্রেন্ড রিকোয়েস্ট পাঠানো হয়েছে।`
    });

    const targetSock = socketsByPhone.get(targetPhone);
    if (targetSock) {
      io.to(targetSock).emit("user:sync", cleanUser(toUser));
      io.to(targetSock).emit("system:alert", {
        type: "notify",
        sound: "notify",
        text: `নতুন ফ্রেন্ড রিকোয়েস্ট: ${fromUser.name} (${fromPhone}) আপনাকে যুক্ত করতে চায়।`
      });
    }
  });

  // ফ্রেন্ড রিকোয়েস্ট এক্সেপ্ট বা রিজেক্ট
  socket.on("friend:decideReq", ({ myPhone, requesterPhone, accept }) => {
    const me = users.get(myPhone);
    const reqUser = users.get(requesterPhone);
    if (!me || !reqUser) return;

    me.incomingRequests = me.incomingRequests.filter((p) => p !== requesterPhone);
    reqUser.outgoingRequests = reqUser.outgoingRequests.filter((p) => p !== myPhone);

    if (accept) {
      if (!me.friends.includes(requesterPhone)) me.friends.push(requesterPhone);
      if (!reqUser.friends.includes(myPhone)) reqUser.friends.push(myPhone);
    }

    socket.emit("user:sync", cleanUser(me));
    socket.emit("system:alert", {
      type: "info",
      sound: "notify",
      text: accept
        ? `${reqUser.name}-এর ফ্রেন্ড রিকোয়েস্ট এক্সেপ্ট করা হয়েছে। এখন মেসেজ ও কল করতে পারবেন।`
        : `${reqUser.name}-এর ফ্রেন্ড রিকোয়েস্ট বাতিল করা হয়েছে।`
    });

    const reqSock = socketsByPhone.get(requesterPhone);
    if (reqSock) {
      io.to(reqSock).emit("user:sync", cleanUser(reqUser));
      io.to(reqSock).emit("system:alert", {
        type: "notify",
        sound: "notify",
        text: accept
          ? `${me.name} আপনার ফ্রেন্ড রিকোয়েস্ট এক্সেপ্ট করেছে!`
          : `${me.name} আপনার ফ্রেন্ড রিকোয়েস্ট গ্রহণ করেনি।`
      });
    }
  });

  // ফ্রেন্ডদের মাঝে মেসেজ + স্টেটাস আপডেট
  socket.on("msg:send", ({ tempId, fromPhone, toPhone, text }) => {
    const sender = users.get(fromPhone);
    const receiver = users.get(toPhone);
    if (!sender || !receiver) {
      socket.emit("msg:status", { tempId, toPhone, status: "failed", reason: "ইউজার পাওয়া যায়নি" });
      return;
    }
    if (!sender.friends.includes(toPhone)) {
      socket.emit("msg:status", {
        tempId,
        toPhone,
        status: "failed",
        reason: "আগে ফ্রেন্ড রিকোয়েস্ট পাঠিয়ে এক্সেপ্ট করান"
      });
      socket.emit("system:alert", {
        type: "error",
        text: "মেসেজ যায়নি: আপনারা এখনো ফ্রেন্ড হননি। আগে ফ্রেন্ড রিকোয়েস্ট এক্সেপ্ট করুন।"
      });
      return;
    }

    const msgId = `m_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const time = new Date().toLocaleTimeString("bn-BD", { hour: "2-digit", minute: "2-digit" });
    const recSock = socketsByPhone.get(toPhone);
    const initialStatus = recSock ? "delivered" : "sent";

    const msgObj = {
      id: msgId,
      tempId,
      from: fromPhone,
      fromName: sender.name,
      to: toPhone,
      text,
      time,
      status: initialStatus
    };

    if (!sender.messages[toPhone]) sender.messages[toPhone] = [];
    if (!receiver.messages[fromPhone]) receiver.messages[fromPhone] = [];
    sender.messages[toPhone].push(msgObj);
    receiver.messages[fromPhone].push(msgObj);

    socket.emit("msg:delivered", { peerPhone: toPhone, msg: msgObj });

    if (recSock) {
      io.to(recSock).emit("msg:incoming", { peerPhone: fromPhone, msg: msgObj });
      io.to(recSock).emit("system:alert", {
        type: "notify",
        sound: "notify",
        text: `${sender.name} মেসেজ পাঠিয়েছেন: ${text}`
      });
    }
  });

  // মেসেজ সিন মার্ক
  socket.on("msg:seen", ({ myPhone, peerPhone, msgIds }) => {
    const me = users.get(myPhone);
    const peer = users.get(peerPhone);
    if (!me || !peer) return;

    const myList = me.messages[peerPhone] || [];
    myList.forEach((m) => {
      if (!msgIds || msgIds.includes(m.id)) m.status = "seen";
    });

    const peerList = peer.messages[myPhone] || [];
    peerList.forEach((m) => {
      if (!msgIds || msgIds.includes(m.id)) m.status = "seen";
    });

    const peerSock = socketsByPhone.get(peerPhone);
    if (peerSock) {
      io.to(peerSock).emit("msg:seenUpdate", { peerPhone: myPhone, msgIds });
    }
  });

  // গ্রুপ তৈরি ও গ্রুপ মেসেজ
  socket.on("group:create", ({ ownerPhone, name, memberPhones }) => {
    const gName = (name || "").trim();
    if (!ownerPhone || !gName) {
      socket.emit("system:alert", {
        type: "error",
        text: "গ্রুপ তৈরি হয়নি: গ্রুপের নাম দিতে হবে (উদাহরণ: ফ্যামিলি গ্রুপ)।"
      });
      return;
    }
    const gId = `grp_${Date.now()}`;
    const uniqueMembers = [...new Set([ownerPhone, ...(memberPhones || [])])].filter((p) => users.has(p));
    const grp = {
      id: gId,
      name: gName,
      ownerPhone,
      members: uniqueMembers,
      messages: []
    };
    groups.set(gId, grp);
    uniqueMembers.forEach((mPhone) => broadcastGroupsToUser(mPhone));
    socket.emit("system:alert", {
      type: "success",
      sound: "notify",
      text: `গ্রুপ "${gName}" তৈরি হয়েছে।`
    });
  });

  socket.on("group:msg", ({ groupId, fromPhone, text }) => {
    const grp = groups.get(groupId);
    const sender = users.get(fromPhone);
    if (!grp || !sender || !grp.members.includes(fromPhone)) return;

    const msgObj = {
      id: `gm_${Date.now()}`,
      from: fromPhone,
      fromName: sender.name,
      text,
      time: new Date().toLocaleTimeString("bn-BD", { hour: "2-digit", minute: "2-digit" }),
      status: "sent"
    };
    grp.messages.push(msgObj);
    grp.members.forEach((mPhone) => {
      const sid = socketsByPhone.get(mPhone);
      if (sid) io.to(sid).emit("group:msgNew", { groupId, msg: msgObj });
    });
  });

  // ১-টু-১ কল / ভিডিও কল সিগন্যালিং
  socket.on("call:start", ({ fromPhone, toPhone, callType, offer }) => {
    const sender = users.get(fromPhone);
    const receiver = users.get(toPhone);
    if (!sender || !receiver) return;

    if (!sender.friends.includes(toPhone)) {
      socket.emit("system:alert", {
        type: "error",
        text: "কল করা যায়নি: আগে ফ্রেন্ড রিকোয়েস্ট এক্সেপ্ট করান।"
      });
      return;
    }

    const recSock = socketsByPhone.get(toPhone);
    if (!recSock) {
      socket.emit("system:alert", {
        type: "info",
        text: `${receiver.name} (${toPhone}) এখন অফলাইনে আছেন। অনলাইনে এলে কল করতে পারবেন।`
      });
      return;
    }

    io.to(recSock).emit("call:ringing", {
      fromPhone,
      fromName: sender.name,
      callType,
      offer
    });
  });

  socket.on("call:accept", ({ toPhone, answer }) => {
    const targetSock = socketsByPhone.get(toPhone);
    if (targetSock) io.to(targetSock).emit("call:accepted", { answer });
  });

  socket.on("call:ice", ({ toPhone, candidate }) => {
    const targetSock = socketsByPhone.get(toPhone);
    if (targetSock) io.to(targetSock).emit("call:ice", { candidate });
  });

  socket.on("call:end", ({ toPhone }) => {
    const targetSock = socketsByPhone.get(toPhone);
    if (targetSock) io.to(targetSock).emit("call:ended");
  });

  // গ্রুপ কল / ভয়েস / স্ক্রিন শেয়ার সিগন্যালিং
  socket.on("group:callSignal", ({ groupId, fromPhone, mode, signalType, payload }) => {
    const grp = groups.get(groupId);
    const sender = users.get(fromPhone);
    if (!grp || !sender) return;

    grp.members.forEach((mPhone) => {
      if (mPhone === fromPhone) return;
      const sid = socketsByPhone.get(mPhone);
      if (sid) {
        io.to(sid).emit("group:callSignal", {
          groupId,
          fromPhone,
          fromName: sender.name,
          mode,
          signalType,
          payload
        });
      }
    });
  });

  socket.on("disconnect", () => {
    if (socket.data.phone) {
      socketsByPhone.delete(socket.data.phone);
    }
  });
});

server.listen(PORT, () => {
  console.log(`RS Voice Call running on port ${PORT}`);
});
