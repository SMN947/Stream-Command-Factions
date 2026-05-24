const path = require("path");
const http = require("http");
const express = require("express");
const WebSocket = require("ws");
const tmi = require("tmi.js");
const dotenv = require("dotenv");
const TwitchChatIntegration = require("./utils/twitchChatIntegration");

dotenv.config();

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

const APP_PORT = Number(process.env.APP_PORT || 3000);
const ROUND_SECONDS = Number(process.env.ROUND_SECONDS || 30);


app.use(express.json());
app.use(express.static(path.join(__dirname, "../public")));


server.listen(APP_PORT, "0.0.0.0", () => {
    console.log(`[poc] server listening on port ${APP_PORT}`);
    TwitchChatIntegration();
});