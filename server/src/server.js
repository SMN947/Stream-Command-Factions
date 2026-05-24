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
const MAP_SIZE = Math.max(3, Number(process.env.MAP_SIZE || 5));
const MAX_EVENTS = 80;

const VALID_FACTIONS = new Set(["fuego", "hielo"]);
const VALID_CLASSES = new Set(["recolector", "guerrero"]);
const VALID_POSITIONS = new Set(["ataque", "defensa"]);

function toCoord(row, col) {
    return `${String.fromCharCode(65 + row)}${col + 1}`;
}

function createProvince(row, col) {
    return {
        coordinates: toCoord(row, col),
        owner: "neutral",
        defenseCurrent: 10,
        defenseMax: 10,
        goldPassive: 1,
        siegeState: null,
        attackers: [],
        defenders: []
    };
}

function createInitialState() {
    const provinces = [];
    for (let row = 0; row < MAP_SIZE; row += 1) {
        for (let col = 0; col < MAP_SIZE; col += 1) {
            provinces.push(createProvince(row, col));
        }
    }

    return {
        meta: {
            roundSeconds: ROUND_SECONDS,
            roundNumber: 1,
            roundEndsAt: Date.now() + ROUND_SECONDS * 1000,
            persistence: "memory"
        },
        users: {},
        provinces,
        events: []
    };
}

const gameState = createInitialState();

function broadcast(payload) {
    io.emit("stream:event", payload);
}

function getSecondsRemaining() {
    return Math.max(0, Math.ceil((gameState.meta.roundEndsAt - Date.now()) / 1000));
}

function getFactionSummary() {
    const base = {
        fuego: {
            id: "fuego",
            name: "Fuego",
            gold: 0,
            users: 0,
            collectors: 0,
            warriors: 0,
            attack: 0,
            defense: 0,
            provinces: 0
        },
        hielo: {
            id: "hielo",
            name: "Hielo",
            gold: 0,
            users: 0,
            collectors: 0,
            warriors: 0,
            attack: 0,
            defense: 0,
            provinces: 0
        }
    };

    Object.values(gameState.users).forEach((player) => {
        if (!player.faction || !base[player.faction]) {
            return;
        }

        base[player.faction].users += 1;
        base[player.faction].gold = player.goldFaction || base[player.faction].gold;

        if (player.classType === "recolector") {
            base[player.faction].collectors += 1;
        }

        if (player.classType === "guerrero") {
            base[player.faction].warriors += 1;
            if (player.position === "ataque") {
                base[player.faction].attack += 1;
            } else {
                base[player.faction].defense += 1;
            }
        }
    });

    gameState.provinces.forEach((province) => {
        if (province.owner === "fuego" || province.owner === "hielo") {
            base[province.owner].provinces += 1;
        }
    });

    return [base.fuego, base.hielo];
}

const factionBank = {
    fuego: 0,
    hielo: 0
};

function buildPublicState() {
    return {
        meta: {
            ...gameState.meta,
            secondsRemaining: getSecondsRemaining(),
            mapSize: MAP_SIZE
        },
        factions: getFactionSummary().map((faction) => ({
            ...faction,
            gold: factionBank[faction.id]
        })),
        users: Object.values(gameState.users),
        provinces: gameState.provinces,
        events: gameState.events
    };
}

function emitState() {
    io.emit("game:state", buildPublicState());
    io.emit("game:timer", {
        roundNumber: gameState.meta.roundNumber,
        secondsRemaining: getSecondsRemaining(),
        roundEndsAt: gameState.meta.roundEndsAt
    });
}

function pushEvent(type, message, extras = {}) {
    const event = {
        id: `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
        type,
        message,
        at: new Date().toISOString(),
        ...extras
    };

    gameState.events = [event, ...gameState.events].slice(0, MAX_EVENTS);

    broadcast({
        type,
        text: message,
        ...extras,
        at: event.at
    });
}

function sanitizeUserId(raw) {
    return String(raw || "anon")
        .toLowerCase()
        .replace(/[^a-z0-9_]/g, "")
        .slice(0, 30) || "anon";
}

function getOrCreateUser(rawUser) {
    const id = sanitizeUserId(rawUser);
    if (!gameState.users[id]) {
        gameState.users[id] = {
            id,
            displayName: String(rawUser || id).slice(0, 50),
            faction: null,
            classType: null,
            position: "defensa",
            source: "unknown",
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
        };
    }

    return gameState.users[id];
}

function parsePlayerCommand(commandText) {
    const [actionRaw, argRaw] = String(commandText || "").trim().toLowerCase().split(/\s+/, 2);
    return {
        action: actionRaw || "",
        arg: argRaw || ""
    };
}

function applyPlayerCommand({ userName, commandText, source }) {
    const player = getOrCreateUser(userName);
    player.source = source;
    player.updatedAt = new Date().toISOString();

    const { action, arg } = parsePlayerCommand(commandText);
    if (!action) {
        pushEvent("command_error", `Comando vacio para ${player.displayName}`);
        return;
    }

    if (action === "unirse") {
        if (!VALID_FACTIONS.has(arg)) {
            pushEvent("command_error", `${player.displayName} intento unirse a faccion invalida: ${arg || "(vacia)"}`);
            return;
        }

        player.faction = arg;
        pushEvent("system", `${player.displayName} se unio a ${arg}`);
        emitState();
        return;
    }

    if (action === "clase") {
        if (!player.faction) {
            pushEvent("command_error", `${player.displayName} debe usar !unirse antes de elegir clase`);
            return;
        }

        if (!VALID_CLASSES.has(arg)) {
            pushEvent("command_error", `${player.displayName} selecciono clase invalida: ${arg || "(vacia)"}`);
            return;
        }

        player.classType = arg;
        if (arg !== "guerrero") {
            player.position = "defensa";
        }
        pushEvent("system", `${player.displayName} eligio clase ${arg}`);
        emitState();
        return;
    }

    if (action === "posicion") {
        if (!player.faction || player.classType !== "guerrero") {
            pushEvent("command_error", `${player.displayName} necesita ser guerrero para usar !posicion`);
            return;
        }

        if (!VALID_POSITIONS.has(arg)) {
            pushEvent("command_error", `${player.displayName} envio posicion invalida: ${arg || "(vacia)"}`);
            return;
        }

        player.position = arg;
        pushEvent("system", `${player.displayName} se posiciono en ${arg}`);
        emitState();
        return;
    }

    pushEvent("command_error", `${player.displayName} envio comando desconocido: ${action}`);
}

function getFactionUsers(filterFn) {
    const base = {
        fuego: [],
        hielo: []
    };

    Object.values(gameState.users).forEach((player) => {
        if (!player.faction || !base[player.faction]) {
            return;
        }

        if (filterFn(player)) {
            base[player.faction].push(player.displayName);
        }
    });

    return base;
}

function pickTargetProvince(attackerFaction) {
    const enemies = gameState.provinces.filter((province) => province.owner !== attackerFaction);
    if (!enemies.length) {
        return null;
    }

    const index = Math.floor(Math.random() * enemies.length);
    return enemies[index];
}

function resolveRound() {
    const warriorsAttack = getFactionUsers((p) => p.classType === "guerrero" && p.position === "ataque");
    const warriorsDefense = getFactionUsers((p) => p.classType === "guerrero" && p.position === "defensa");
    const collectors = getFactionUsers((p) => p.classType === "recolector");

    factionBank.fuego += collectors.fuego.length;
    factionBank.hielo += collectors.hielo.length;

    gameState.provinces.forEach((province) => {
        province.attackers = [];
        province.defenders = [];
        province.siegeState = null;

        if (province.owner === "fuego" || province.owner === "hielo") {
            factionBank[province.owner] += province.goldPassive;

            if (province.defenseCurrent < province.defenseMax) {
                province.defenseCurrent += 1;
            }
        }
    });

    ["fuego", "hielo"].forEach((attackerFaction) => {
        const attackPower = warriorsAttack[attackerFaction].length * 2;
        if (!attackPower) {
            return;
        }

        const target = pickTargetProvince(attackerFaction);
        if (!target) {
            return;
        }

        const defendingFaction = target.owner === "neutral" ? null : target.owner;
        const defensePower = defendingFaction ? warriorsDefense[defendingFaction].length : 0;
        const damage = Math.max(1, attackPower - defensePower);

        target.attackers = warriorsAttack[attackerFaction].slice(0, 15);
        target.defenders = defendingFaction ? warriorsDefense[defendingFaction].slice(0, 15) : [];
        target.siegeState = {
            attacker: attackerFaction,
            defender: defendingFaction || "neutral",
            damage,
            at: new Date().toISOString()
        };

        target.defenseCurrent -= damage;

        if (target.defenseCurrent <= 0) {
            target.owner = attackerFaction;
            target.defenseCurrent = target.defenseMax;
            pushEvent(
                "province_captured",
                `${attackerFaction} capturo ${target.coordinates}`,
                {
                    attacker: attackerFaction,
                    province: target.coordinates
                }
            );
            return;
        }

        pushEvent(
            "province_attack",
            `${attackerFaction} ataco ${target.coordinates} (-${damage} HP)`,
            {
                attacker: attackerFaction,
                province: target.coordinates,
                defenseCurrent: target.defenseCurrent
            }
        );
    });

    gameState.meta.roundNumber += 1;
    gameState.meta.roundEndsAt = Date.now() + gameState.meta.roundSeconds * 1000;
    pushEvent("round_end", `Fin de ronda ${gameState.meta.roundNumber - 1}`);
    emitState();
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

    socket.emit("game:state", buildPublicState());
    socket.emit("game:timer", {
        roundNumber: gameState.meta.roundNumber,
        secondsRemaining: getSecondsRemaining(),
        roundEndsAt: gameState.meta.roundEndsAt
    });

    socket.on("chat:send", (payload) => {
        const text = String(payload?.text || "").trim().slice(0, 200);
        if (!text) {
            return;
        }

        if (text.startsWith("!")) {
            const commandText = text.slice(1).trim();
            applyPlayerCommand({
                userName: payload?.from || "web_user",
                commandText,
                source: "web"
            });
            return;
        }

        broadcast({
            type: "chat",
            from: payload?.from || "web",
            text,
            at: new Date().toISOString()
        });
    });

    socket.on("command:send", (payload) => {
        const userName = String(payload?.user || "web_user").trim();
        const commandText = String(payload?.command || "").trim();
        if (!userName || !commandText) {
            return;
        }

        applyPlayerCommand({
            userName,
            commandText,
            source: "web"
        });
    });

    socket.on("disconnect", () => {
        console.log(`[poc] socket.io client disconnected: ${socket.id}`);
    });
});

setInterval(() => {
    if (Date.now() >= gameState.meta.roundEndsAt) {
        resolveRound();
        return;
    }

    io.emit("game:timer", {
        roundNumber: gameState.meta.roundNumber,
        secondsRemaining: getSecondsRemaining(),
        roundEndsAt: gameState.meta.roundEndsAt
    });
}, 1000);


server.listen(APP_PORT, "0.0.0.0", () => {
    console.log(`[poc] server listening on port ${APP_PORT}`);
    TwitchChatIntegration((acceptedCommand) => {
        broadcast({
            type: "twitch_command",
            ...acceptedCommand,
            text: `${acceptedCommand.user}: ${acceptedCommand.command}`
        });

        applyPlayerCommand({
            userName: acceptedCommand.user,
            commandText: acceptedCommand.command,
            source: "twitch"
        });
    });

    pushEvent("system", "Motor de juego en memoria iniciado");
    emitState();
});