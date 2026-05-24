const path = require("path");
const http = require("http");
const express = require("express");
const WebSocket = require("ws");
const tmi = require("tmi.js");
const dotenv = require("dotenv");

dotenv.config();

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

const APP_PORT = Number(process.env.APP_PORT || 3000);
const ROUND_SECONDS = Number(process.env.ROUND_SECONDS || 30);
const TWITCH_ENABLED = String(process.env.TWITCH_ENABLED || "false").toLowerCase() === "true";
const TWITCH_CHANNEL = String(process.env.TWITCH_CHANNEL || "").trim().toLowerCase();
const TWITCH_BOT_USERNAME = String(process.env.TWITCH_BOT_USERNAME || "").trim();
const TWITCH_OAUTH_TOKEN = String(process.env.TWITCH_OAUTH_TOKEN || "").trim();
const TWITCH_COMMAND_PREFIX = String(process.env.TWITCH_COMMAND_PREFIX || "!");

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

function ingestCommand(user, command, source = "api") {
  const normalizedUser = String(user || "anon").slice(0, 50);
  const normalizedCommand = String(command || "").trim().slice(0, 80);

  if (!normalizedCommand) {
    return null;
  }

  const item = {
    id: `${Date.now()}-${Math.random().toString(16).slice(2, 7)}`,
    user: normalizedUser,
    command: normalizedCommand,
    source,
    at: new Date().toISOString()
  };

  state.commands.push(item);
  state.totalCommands += 1;

  broadcast({ type: "command:new", data: item });
  broadcast(snapshot());

  return item;
}

function maybeConnectTwitchChat() {
  if (!TWITCH_ENABLED) {
    console.log("[poc] twitch chat ingest disabled (TWITCH_ENABLED=false)");
    return;
  }

  if (!TWITCH_CHANNEL) {
    console.error("[poc] twitch disabled: missing TWITCH_CHANNEL");
    return;
  }

  if (!TWITCH_BOT_USERNAME || !TWITCH_OAUTH_TOKEN) {
    console.error("[poc] twitch disabled: missing TWITCH_BOT_USERNAME or TWITCH_OAUTH_TOKEN");
    return;
  }

  const client = new tmi.Client({
    connection: {
      reconnect: true,
      secure: true
    },
    identity: {
      username: TWITCH_BOT_USERNAME,
      password: TWITCH_OAUTH_TOKEN
    },
    channels: [TWITCH_CHANNEL]
  });

  client.on("connected", (_addr, _port) => {
    console.log(`[poc] twitch connected to #${TWITCH_CHANNEL}`);
    console.log(`[poc] twitch command prefix: '${TWITCH_COMMAND_PREFIX}'`);
  });

  client.on("message", (_channel, tags, message, self) => {
    if (self) {
      return;
    }

    const text = String(message || "").trim();
    if (!text.startsWith(TWITCH_COMMAND_PREFIX)) {
      return;
    }

    const command = text.slice(TWITCH_COMMAND_PREFIX.length).trim();
    const user = String(tags["display-name"] || tags.username || "anon");
    const accepted = ingestCommand(user, command, "twitch");

    if (accepted) {
      console.log(`[poc] twitch command accepted from ${accepted.user}: ${accepted.command}`);
    }
  });

  client.on("disconnected", (reason) => {
    console.error(`[poc] twitch disconnected: ${reason}`);
  });

  client.connect().catch((error) => {
    console.error(`[poc] twitch connect error: ${error.message}`);
  });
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

  const item = ingestCommand(user, command, "api");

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
  maybeConnectTwitchChat();
});
