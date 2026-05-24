const path = require("path");
const http = require("http");
const express = require("express");
const { Server } = require("socket.io");
const dotenv = require("dotenv");
const TwitchChatIntegration = require("./utils/twitchChatIntegration");

dotenv.config();

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
    cors: {
        origin: "*"
    }
});

const APP_PORT = Number(process.env.APP_PORT || 3000);
const ROUND_SECONDS = Number(process.env.ROUND_SECONDS || 30);

function broadcast(payload) {
    io.emit("stream:event", payload);
}


app.use(express.json());
app.use(express.static(path.join(__dirname, "../public")));

io.on("connection", (socket) => {
    console.log(`[poc] socket.io client connected: ${socket.id}`);

    socket.emit("stream:event", {
        type: "connected",
        clientId: socket.id,
        roundSeconds: ROUND_SECONDS,
        at: new Date().toISOString()
    });

    socket.on("chat:send", (payload) => {
        const text = String(payload?.text || "").trim().slice(0, 200);
        if (!text) {
            return;
        }

        broadcast({
            type: "chat",
            from: payload?.from || "web",
            text,
            at: new Date().toISOString()
        });
    });

    socket.on("disconnect", () => {
        console.log(`[poc] socket.io client disconnected: ${socket.id}`);
    });
});


server.listen(APP_PORT, "0.0.0.0", () => {
    console.log(`[poc] server listening on port ${APP_PORT}`);
    TwitchChatIntegration((acceptedCommand) => {
        broadcast({
            type: "twitch_command",
            ...acceptedCommand,
            text: `${acceptedCommand.user}: ${acceptedCommand.command}`
        });
    });
});