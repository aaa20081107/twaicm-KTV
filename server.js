require("dotenv").config();

const crypto = require("crypto");
const http = require("http");
const fs = require("fs");
const express = require("express");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
    cors: { origin: true, methods: ["GET", "POST"] }
});

app.use(express.json());
app.use((req, res, next) => {
    if (/\.html?$/i.test(req.path)) {
        res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
        res.setHeader("Pragma", "no-cache");
        res.setHeader("Expires", "0");
    }
    next();
});
app.use(express.static(__dirname));

const rooms = new Map();
const ROOM_PATTERN = /^[A-Z0-9]{5}$/;
const ROOM_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const IDLE_LIMIT_MS = 2 * 60 * 60 * 1000;
const DEFAULT_VIDEO_ID = "2gf3cVY8IPE";
const CURRENT_VERSION =
    require(`${__dirname}/package.json`).version || "0.0.0";

app.get("/api/health", (_req, res) => {
    res.json({ ok: true, uptime: process.uptime() });
});

app.get("/api/changelog", async (_req, res) => {
    const repo = process.env.GITHUB_REPO || "aaa20081107/twaicm-KTV";
    const token = process.env.GITHUB_TOKEN;
    try {
        const response = await fetch(
            `https://api.github.com/repos/${repo}/contents/CHANGELOG.md`,
            {
                headers: {
                    ...(token
                        ? { Authorization: `Bearer ${token}` }
                        : {}),
                    Accept: "application/vnd.github+json",
                    "User-Agent": "twaicm-ktv/1.0"
                }
            }
        );
        if (response.ok) {
            const data = await response.json();
            const content = Buffer.from(data.content || "", "base64")
                .toString("utf8");
            if (content) {
                return res.json({
                    content,
                    currentVersion: CURRENT_VERSION,
                    latestVersion: parseLatestVersion(content),
                    repoUrl: `https://github.com/${repo}`
                });
            }
        }
    } catch {
        // Fall back to bundled CHANGELOG.md.
    }
    try {
        const content = fs.readFileSync(
            `${__dirname}/CHANGELOG.md`,
            "utf8"
        );
        return res.json({
            content,
            currentVersion: CURRENT_VERSION,
            latestVersion: parseLatestVersion(content),
            repoUrl: `https://github.com/${repo}`
        });
    } catch {
        return res.status(404).json({
            message: "更新日誌尚未建立"
        });

    }
});

function parseLatestVersion(content) {
    const match = String(content).match(
        /^##\s+v?(\d+\.\d+\.\d+)/m
    );
    return match?.[1] || null;
}

app.get("/api/search", async (req, res) => {
    const query = String(req.query.q || "").trim();
    if (!query) {
        return res.status(400).json({ message: "請輸入搜尋歌名" });
    }
    const encoded = encodeURIComponent(query);
    const endpoints = [
        `https://yewtu.be/api/v1/search?q=${encoded}&type=video&sort_by=relevance&page=1`,
        `https://piped.video/api/v1/search?q=${encoded}&filter=videos`
    ];
    for (const endpoint of endpoints) {
        try {
            const response = await fetch(endpoint, {
                headers: { "User-Agent": "twaicm-ktv/1.0" }
            });
            if (!response.ok) continue;
            const data = await response.json();
            const items = Array.isArray(data) ? data : data.items;
            if (!Array.isArray(items)) continue;
            const results = items.slice(0, 10).map(item => ({
                id: item.videoId || item.url?.split("v=")[1]?.split("&")[0],
                title: item.title || item.name || "未命名歌曲",
                author: item.author || item.uploaderName || "",
                duration: item.lengthSeconds || item.duration || 0,
                thumbnail:
                    item.videoThumbnails?.[0]?.url ||
                    item.thumbnail ||
                    (item.videoId
                        ? `https://img.youtube.com/vi/${item.videoId}/mqdefault.jpg`
                        : "")
            })).filter(item => /^[a-zA-Z0-9_-]{11}$/.test(item.id || ""));
            if (results.length) {
                return res.json({ results });
            }
        } catch {
            continue;
        }
    }
    try {
        const response = await fetch(
            `https://www.youtube.com/results?search_query=${encoded}`,
            {
                headers: {
                    "User-Agent":
                        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36",
                    "Accept-Language": "zh-TW,en;q=0.9"
                }
            }
        );
        if (response.ok) {
            const html = await response.text();
            const match = html.match(
                /(?:var )?ytInitialData\s*=\s*(\{.+?\});<\/script>/
            );
            if (match) {
                const initialData = JSON.parse(match[1]);
                const results = [];
                const visit = value => {
                    if (!value || typeof value !== "object") return;
                    if (value.videoRenderer?.videoId) {
                        const renderer = value.videoRenderer;
                        results.push({
                            id: renderer.videoId,
                            title:
                                renderer.title?.runs?.[0]?.text ||
                                renderer.title?.simpleText ||
                                "未命名歌曲",
                            author:
                                renderer.longBylineText?.runs?.[0]?.text ||
                                renderer.ownerText?.runs?.[0]?.text ||
                                "",
                            duration:
                                renderer.lengthText?.simpleText || "",
                            thumbnail:
                                renderer.thumbnail?.thumbnails?.[0]?.url ||
                                `https://img.youtube.com/vi/${renderer.videoId}/mqdefault.jpg`
                        });
                    }
                    Object.values(value).forEach(visit);
                };
                visit(initialData);
                const unique = Array.from(
                    new Map(results.map(item => [item.id, item])).values()
                ).slice(0, 10);
                if (unique.length) {
                    return res.json({ results: unique });
                }
            }
        }
    } catch {
        // Continue to explicit search failure response.
    }
    return res.status(502).json({
        message: "搜尋服務暫時無法使用，請改貼 YouTube 網址"
    });
});

function generateRoomId() {
    let id = "";
    for (let i = 0; i < 5; i++) {
        id += ROOM_ALPHABET[crypto.randomInt(ROOM_ALPHABET.length)];
    }
    return id;
}

async function createUniqueRoomId() {
    for (let attempt = 0; attempt < 30; attempt++) {
        const id = generateRoomId();
        if (!rooms.has(id)) return id;
    }
    throw new Error("無法生成唯一房號");
}

function createRoomState(roomId, data = {}) {
    const playlist = Array.isArray(data.playlist)
        ? data.playlist.filter(Boolean)
        : [];

    return {
        roomId,
        currentVideoId: data.currentVideoId || playlist[0]?.id || null,
        isPlaying: Boolean(data.isPlaying),
        startedAtTimestamp: Number(data.startedAtTimestamp) || null,
        pausedAtSeconds: Number(data.pausedAtSeconds) || 0,
        playlist,
        createdAt: Number(data.createdAt) || Date.now(),
        lastActivityAt: Date.now(),
        hostEmail: data.hostEmail || "",
        roomTimeExpiresAt: Number(data.roomTimeExpiresAt) || null,
        roomTimePendingClose: Boolean(data.roomTimePendingClose),
        roomTimePlaybackEnded: Boolean(data.roomTimePlaybackEnded),
        roomTimeResetToken: Number(data.roomTimeResetToken) || null,
        roomTimePauseStartedAt: Number(data.roomTimePauseStartedAt) || null,
        adminPaused: Boolean(data.adminPaused),
        connections: 0
    };
}

async function loadRoom(roomId) {
    return rooms.get(roomId) || null;
}

function publicState(state) {
    return {
        roomId: state.roomId,
        currentVideoId: state.currentVideoId,
        isPlaying: state.isPlaying,
        startedAtTimestamp: state.startedAtTimestamp,
        pausedAtSeconds: state.pausedAtSeconds,
        playlist: state.playlist,
        createdAt: state.createdAt,
        lastActivityAt: state.lastActivityAt,
        roomTimeExpiresAt: state.roomTimeExpiresAt,
        roomTimePendingClose: state.roomTimePendingClose,
        roomTimePlaybackEnded: state.roomTimePlaybackEnded,
        roomTimeResetToken: state.roomTimeResetToken,
        roomTimePauseStartedAt: state.roomTimePauseStartedAt,
        adminPaused: state.adminPaused
    };
}

function connectionCount(roomId) {
    return io.sockets.adapter.rooms.get(roomId)?.size || 0;
}

function closeRoom(roomId, message = "包廂已由管理員強制關閉") {
    rooms.delete(roomId);
    io.to(roomId).emit("room:closed", { message });
    io.socketsLeave(roomId);
    io.emit("admin:refresh");
}

function applyControl(state, type, payload = {}) {
    switch (type) {
        case "PLAY_PAUSE":
            if (state.isPlaying) {
                state.pausedAtSeconds = calculateCurrentSeconds(state);
                state.startedAtTimestamp = null;
                state.isPlaying = false;
            } else {
                state.startedAtTimestamp = Date.now();
                state.isPlaying = true;
            }
            break;
        case "SEEK": {
            const seconds = Number(payload.seconds ?? payload.val);
            if (!Number.isFinite(seconds)) return false;
            state.pausedAtSeconds =
                Math.max(0, calculateCurrentSeconds(state) + seconds);
            state.startedAtTimestamp =
                state.isPlaying ? Date.now() : null;
            break;
        }
        case "REPLAY":
            state.pausedAtSeconds = 0;
            state.startedAtTimestamp = Date.now();
            state.isPlaying = true;
            break;
        case "NEXT_SONG":
            state.playlist.shift();
            state.currentVideoId = state.playlist[0]?.id || null;
            state.pausedAtSeconds = 0;
            state.startedAtTimestamp =
                state.currentVideoId ? Date.now() : null;
            state.isPlaying = Boolean(state.currentVideoId);
            break;
        default:
            return false;
    }
    state.lastActivityAt = Date.now();
    return true;
}

function setAdminPaused(state, paused) {
    if (paused && !state.adminPaused) {
        state.roomTimePauseStartedAt = Date.now();
    } else if (!paused && state.adminPaused &&
        state.roomTimePauseStartedAt) {
        const elapsed = Date.now() - state.roomTimePauseStartedAt;
        if (state.roomTimeExpiresAt) {
            state.roomTimeExpiresAt += elapsed;
        }
        state.roomTimePauseStartedAt = null;
    }
    state.adminPaused = paused;
}

function emitState(roomId) {
    const state = rooms.get(roomId);
    if (!state) return;
    state.connections = connectionCount(roomId);
    io.to(roomId).emit("state:update", {
        state: publicState(state),
        serverNow: Date.now()
    });
}

function calculateCurrentSeconds(state, now = Date.now()) {
    if (!state.isPlaying || !state.startedAtTimestamp) {
        return state.pausedAtSeconds;
    }
    return state.pausedAtSeconds +
        (now - state.startedAtTimestamp) / 1000;
}

function sanitizeSong(song) {
    const id = String(song?.id || "").trim();
    const title = String(song?.title || "新點播歌曲").trim();
    const uid = String(song?.uid || `u${Date.now()}`).trim();
    if (!/^[a-zA-Z0-9_-]{11}$/.test(id)) return null;
    return { id, title: title.slice(0, 120), uid };
}

app.get("/api/rooms/:room/validate", async (req, res) => {
    const roomId = String(req.params.room || "").toUpperCase();
    if (!ROOM_PATTERN.test(roomId)) {
        return res.status(400).json({
            valid: false,
            message: "房號格式錯誤，請輸入 5 碼英數房號"
        });
    }
    if (!rooms.has(roomId)) {
        return res.status(404).json({
            valid: false,
            message: "房號不存在或已關閉"
        });
    }
    return res.json({ valid: true, roomId });
});

io.on("connection", socket => {
    socket.on("room:create", async ({ password }, callback) => {
        if (!process.env.ADMIN_PASSWORD || password !== process.env.ADMIN_PASSWORD) {
            return callback?.({ ok: false, message: "管理員密碼錯誤" });
        }
        try {
            const roomId = await createUniqueRoomId();
            const createdAt = Date.now();
            rooms.set(roomId, createRoomState(roomId, {
                createdAt,
                isPlaying: true
            }));
            io.emit("admin:refresh");
            callback?.({ ok: true, roomId });
        } catch (error) {
            callback?.({ ok: false, message: error.message });
        }
    });

    socket.on("room:join", async ({ roomId, role }, callback) => {
        roomId = String(roomId || "").toUpperCase();
        if (!ROOM_PATTERN.test(roomId)) {
            return callback?.({ ok: false, message: "房號格式錯誤" });
        }
        if (!["host", "remote"].includes(role)) {
            return callback?.({ ok: false, message: "無效連線角色" });
        }
        const state = await loadRoom(roomId);
        if (!state) {
            return callback?.({
                ok: false,
                message: "房號不存在或已關閉"
            });
        }
        socket.join(roomId);
        socket.data.roomId = roomId;
        socket.data.role = role;
        callback?.({
            ok: true,
            roomId,
            state: publicState(state),
            serverNow: Date.now()
        });
        emitState(roomId);
    });

    socket.on("command", async ({ type, payload = {} }) => {
        const roomId = socket.data.roomId;
        const state = rooms.get(roomId);
        if (!roomId || !state) return;
        state.lastActivityAt = Date.now();

        if ((state.roomTimePendingClose || state.roomTimePlaybackEnded) &&
            !socket.data.isAdmin) {
            return;
        }
        if (state.adminPaused &&
            ["PLAY_PAUSE", "REPLAY", "NEXT_SONG"].includes(type)) {
            return;
        }
        if (state.adminPaused && type === "ADD_SONG" &&
            state.playlist.length === 0) {
            return;
        }

        switch (type) {
            case "ADD_SONG": {
                const song = sanitizeSong(payload.song);
                if (!song) return;
                const wasEmpty = state.playlist.length === 0;
                state.playlist.push(song);
                state.currentVideoId =
                    state.currentVideoId || state.playlist[0]?.id || null;
                if (wasEmpty) {
                    state.pausedAtSeconds = 0;
                    state.startedAtTimestamp = Date.now();
                    state.isPlaying = true;
                }
                break;
            }
            case "PLAY_PAUSE":
                applyControl(state, "PLAY_PAUSE");
                if (state.isPlaying) setAdminPaused(state, false);
                break;
            case "SEEK": {
                applyControl(state, "SEEK", payload);
                break;
            }
            case "REPLAY":
                applyControl(state, "REPLAY");
                setAdminPaused(state, false);
                break;
            case "NEXT_SONG":
                applyControl(state, "NEXT_SONG");
                setAdminPaused(state, false);
                break;
            case "PRIORITIZE_SONG": {
                const uid = String(payload.uid || "");
                const index =
                    state.playlist.findIndex(song => song.uid === uid);
                if (index <= 1) break;
                const [song] = state.playlist.splice(index, 1);
                state.playlist.splice(1, 0, song);
                break;
            }
            case "REMOVE_SONG": {
                const uid = String(payload.uid || "");
                state.playlist =
                    state.playlist.filter(song => song.uid !== uid);
                state.currentVideoId =
                    state.playlist[0]?.id || null;
                break;
            }
            default:
                return;
        }

        io.to(roomId).emit("command", {
            type,
            payload,
            state: publicState(state),
            serverNow: Date.now()
        });
        emitState(roomId);
        const playlistChanged = [
            "ADD_SONG",
            "REMOVE_SONG",
            "PRIORITIZE_SONG",
            "NEXT_SONG"
        ].includes(type);
        if (playlistChanged) {
            io.emit("admin:refresh");
        } else if (["PLAY_PAUSE", "REPLAY"].includes(type)) {
            io.emit("admin:state", {
                roomId,
                state: publicState(state)
            });
        }
    });

    socket.on("host:position", ({ seconds }) => {
        const roomId = socket.data.roomId;
        const state = rooms.get(roomId);
        if (!roomId || !state || socket.data.role !== "host") return;
        const value = Number(seconds);
        if (!Number.isFinite(value)) return;
        state.pausedAtSeconds = Math.max(0, value);
        state.startedAtTimestamp =
            state.isPlaying ? Date.now() : null;
        state.lastActivityAt = Date.now();
    });

    socket.on("host:ended", () => {
        const roomId = socket.data.roomId;
        const state = rooms.get(roomId);
        if (!roomId || !state || !state.roomTimePendingClose) return;
        state.roomTimePlaybackEnded = true;
        state.roomTimePendingClose = false;
        state.currentVideoId = null;
        state.playlist = [];
        state.isPlaying = true;
        state.pausedAtSeconds = 0;
        state.startedAtTimestamp = null;
        emitState(roomId);
        io.emit("admin:refresh");
    });

    socket.on("admin:auth", async ({ password }, callback) => {
        if (!process.env.ADMIN_PASSWORD || password !== process.env.ADMIN_PASSWORD) {
            return callback?.({
                ok: false,
                message: "沒有管理員權限"
            });
        }
        socket.data.isAdmin = true;
        callback?.({ ok: true });
    });

    socket.on("admin:list", async () => {
        if (!socket.data.isAdmin) return;
        const list = Array.from(rooms.entries()).map(([roomId, state]) => {
            return {
                roomId,
                currentVideoId: state.currentVideoId,
                isPlaying: state.isPlaying,
                startedAtTimestamp: state.startedAtTimestamp,
                pausedAtSeconds: state.pausedAtSeconds,
                playlist: state.playlist,
                createdAt: state.createdAt,
                lastActivityAt: state.lastActivityAt,
                roomTimeExpiresAt: state.roomTimeExpiresAt,
                roomTimePendingClose: state.roomTimePendingClose,
                roomTimePlaybackEnded: state.roomTimePlaybackEnded,
                roomTimeResetToken: state.roomTimeResetToken,
                roomTimePauseStartedAt: state.roomTimePauseStartedAt,
                adminPaused: state.adminPaused,
                connections: connectionCount(roomId)
            };
        });
        socket.emit("admin:list", list);
    });

    socket.on("admin:close", async ({ roomId }) => {
        if (!socket.data.isAdmin) return;
        roomId = String(roomId || "").toUpperCase();
        closeRoom(roomId);
    });

    socket.on("admin:sync-host", ({ roomId }, callback) => {
        if (!socket.data.isAdmin) {
            callback?.({ ok: false, message: "沒有管理員權限" });
            return;
        }
        roomId = String(roomId || "").toUpperCase();
        const state = rooms.get(roomId);
        if (!state) {
            callback?.({ ok: false, message: "包廂不存在" });
            return;
        }
        io.to(roomId).emit("host:sync", {
            state: publicState(state),
            serverNow: Date.now()
        });
        emitState(roomId);
        callback?.({ ok: true });
    });

    socket.on("admin:command", ({ roomId, type, payload = {} }) => {
        if (!socket.data.isAdmin) return;
        roomId = String(roomId || "").toUpperCase();
        const state = rooms.get(roomId);
        if (!state || !applyControl(state, type, payload)) return;
        if (type === "PLAY_PAUSE") {
            setAdminPaused(state, !state.isPlaying);
        } else if (["REPLAY", "NEXT_SONG"].includes(type)) {
            setAdminPaused(state, false);
        }
        io.to(roomId).emit("command", {
            type,
            payload,
            state: publicState(state),
            serverNow: Date.now()
        });
        emitState(roomId);
        if (type === "NEXT_SONG") {
            io.emit("admin:refresh");
        } else if (["PLAY_PAUSE", "REPLAY"].includes(type)) {
            io.emit("admin:state", {
                roomId,
                state: publicState(state)
            });
        }
    });

    socket.on("admin:set-time", ({ roomId, minutes }) => {
        if (!socket.data.isAdmin) return;
        roomId = String(roomId || "").toUpperCase();
        const state = rooms.get(roomId);
        if (!state) return;
        const value = Number(minutes);
        if (!Number.isFinite(value) || value < 0) return;
        state.roomTimeExpiresAt =
            value > 0 ? Date.now() + value * 60 * 1000 : null;
        state.roomTimePendingClose = false;
        state.roomTimePlaybackEnded = false;
        state.roomTimeResetToken = Date.now();
        state.roomTimePauseStartedAt = null;
        state.adminPaused = false;
        state.lastActivityAt = Date.now();
        emitState(roomId);
        io.emit("admin:refresh");
    });

    socket.on("disconnect", () => {
        const roomId = socket.data.roomId;
        if (roomId) setTimeout(() => emitState(roomId), 50);
    });
});

setInterval(() => {
    const now = Date.now();
    for (const [roomId, state] of rooms.entries()) {
        if (now - state.lastActivityAt <= IDLE_LIMIT_MS) continue;
        rooms.delete(roomId);
        io.to(roomId).emit("room:closed", {
            message: "包廂因閒置超過 2 小時已自動回收"
        });
        io.socketsLeave(roomId);
        io.emit("admin:refresh");
    }
}, 10 * 60 * 1000);

setInterval(() => {
    const now = Date.now();
    for (const [roomId, state] of rooms.entries()) {
        if (!state.roomTimeExpiresAt ||
            state.roomTimePendingClose ||
            state.adminPaused ||
            now < state.roomTimeExpiresAt) continue;
        const defaultPlayback =
            state.playlist.length === 0 &&
            !state.currentVideoId &&
            (!state.roomTimePlaybackEnded ||
                state.currentVideoId !== DEFAULT_VIDEO_ID);
        if (defaultPlayback) {
            state.roomTimePendingClose = false;
            state.roomTimePlaybackEnded = true;
            state.currentVideoId = null;
            state.playlist = [];
            state.isPlaying = true;
            state.pausedAtSeconds = 0;
            state.startedAtTimestamp = null;
            emitState(roomId);
            io.emit("admin:refresh");
            continue;
        }
        state.roomTimePendingClose = true;
        emitState(roomId);
        io.emit("admin:refresh");
    }
}, 1000);

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`KTV server listening on port ${PORT}`);
});
