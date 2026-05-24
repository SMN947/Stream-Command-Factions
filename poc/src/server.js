const path = require("path");
const http = require("http");
const express = require("express");
const WebSocket = require("ws");
const dotenv = require("dotenv");

dotenv.config();

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

const APP_PORT = Number(process.env.APP_PORT || 3000);
const ROUND_SECONDS = Number(process.env.ROUND_SECONDS || 30);

app.use(express.json());
app.use(express.static(path.join(__dirname, "../public")));

const state = {
  roundId: 1,
  secondsLeft: ROUND_SECONDS,
  commands: [],
  totalCommands: 0,
  startedAt: new Date().toISOString()
};

function broadcast(payload) {
  const body = JSON.stringify(payload);
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(body);
    }
  }
}

function snapshot() {
  return {
    type: "state",
    data: {
      ...state,
      display: process.env.DISPLAY_ID || ":99",
      appUrl: process.env.APP_URL || `http://127.0.0.1:${APP_PORT}`
    }
  };
}

function closeRound() {
  const winner = state.commands.length > 0 ? state.commands[0] : null;

  broadcast({
    type: "round:closed",
    data: {
      roundId: state.roundId,
      winner,
      totalReceived: state.commands.length
    }
  });

  state.roundId += 1;
  state.secondsLeft = ROUND_SECONDS;
  state.commands = [];
}

setInterval(() => {
  state.secondsLeft -= 1;

  if (state.secondsLeft <= 0) {
    closeRound();
  }

  broadcast(snapshot());
}, 1000);

app.get("/health", (_req, res) => {
  res.json({ ok: true, uptimeSec: Math.floor(process.uptime()) });
});

app.get("/api/status", (_req, res) => {
  res.json(snapshot().data);
});

app.post("/api/command", (req, res) => {
  const user = String(req.body?.user || "anon").slice(0, 50);
  const command = String(req.body?.command || "").trim().slice(0, 80);

  if (!command) {
    return res.status(400).json({ ok: false, error: "command is required" });
  }

  const item = {
    id: `${Date.now()}-${Math.random().toString(16).slice(2, 7)}`,
    user,
    command,
    at: new Date().toISOString()
  };

  state.commands.push(item);
  state.totalCommands += 1;

  broadcast({ type: "command:new", data: item });
  broadcast(snapshot());

  return res.status(201).json({ ok: true, accepted: item });
});

wss.on("connection", (socket) => {
  socket.send(JSON.stringify(snapshot()));
});

server.listen(APP_PORT, "0.0.0.0", () => {
  const appUrl = process.env.APP_URL || `http://127.0.0.1:${APP_PORT}`;
  console.log(`[poc] server on ${appUrl}`);
  console.log(`[poc] display ${process.env.DISPLAY_ID || ":99"}`);
  console.log("[poc] send commands with POST /api/command");
});
