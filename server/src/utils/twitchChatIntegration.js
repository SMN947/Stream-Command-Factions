
const tmi = require("tmi.js");
const dotenv = require("dotenv");

dotenv.config();

const TWITCH_ENABLED = String(process.env.TWITCH_ENABLED || "false").toLowerCase() === "true";
const TWITCH_CHANNEL = String(process.env.TWITCH_CHANNEL || "").trim().toLowerCase();
const TWITCH_BOT_USERNAME = String(process.env.TWITCH_BOT_USERNAME || "").trim();
const TWITCH_OAUTH_TOKEN = String(process.env.TWITCH_OAUTH_TOKEN || "").trim();
const TWITCH_COMMAND_PREFIX = String(process.env.TWITCH_COMMAND_PREFIX || "!");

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

  return item;
}

let twitchClient = null;

function TwitchChatIntegration(onCommandAccepted) {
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

  twitchClient = new tmi.Client({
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

  twitchClient.on("connected", (_addr, _port) => {
    console.log(`[poc] twitch connected to #${TWITCH_CHANNEL}`);
    console.log(`[poc] twitch command prefix: '${TWITCH_COMMAND_PREFIX}'`);
  });

  twitchClient.on("message", (_channel, tags, message, self) => {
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
      if (typeof onCommandAccepted === "function") {
        onCommandAccepted(accepted);
      }
    }
  });

  twitchClient.on("disconnected", (reason) => {
    console.error(`[poc] twitch disconnected: ${reason}`);
  });

  twitchClient.connect().catch((error) => {
    console.error(`[poc] twitch connect error: ${error.message}`);
  });
}

function sendTwitchMessage(msg) {
  if (twitchClient && twitchClient.readyState() === "OPEN" && TWITCH_CHANNEL) {
    twitchClient.say(TWITCH_CHANNEL, msg);
  }
}

module.exports = TwitchChatIntegration;
module.exports.sendTwitchMessage = sendTwitchMessage;