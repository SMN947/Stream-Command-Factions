const path = require("path");
const http = require("http");
const express = require("express");
const { Server } = require("socket.io");
const { MongoClient } = require("mongodb");
const dotenv = require("dotenv");
const TwitchChatIntegration = require("./utils/twitchChatIntegration");
const { sendTwitchMessage } = require("./utils/twitchChatIntegration");

dotenv.config();

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
    cors: {
        origin: "*"
    }
});

const APP_PORT = Number(process.env.APP_PORT || 3000);
const ROUND_SECONDS = Number(process.env.ROUND_SECONDS || 60);
const MAP_SIZE = Math.max(3, Number(process.env.MAP_SIZE || 5));
const MAX_EVENTS = 80;
const MONGODB_URI = String(process.env.MONGODB_URI || "").trim();
const MONGODB_DB = String(process.env.MONGODB_DB || "").trim();
const HOMES = {
    fuego: toCoord(0, 0),
    hielo: toCoord(MAP_SIZE - 1, MAP_SIZE - 1)
};
const COLLECTIONS = {
    state: "game_state",
    events: "game_events"
};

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
        defenseCurrent: 1000,
        defenseMax: 1000,
        goldPassive: 0.2,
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
            persistence: "memory",
            homes: HOMES
        },
        users: {},
        provinces,
        events: []
    };
}

const gameState = createInitialState();
let mongoClient = null;
let mongoDb = null;
let persistenceReady = false;
let persistTimer = null;

function findProvinceByCoord(coord) {
    const normalized = String(coord || "").trim().toUpperCase();
    return gameState.provinces.find((province) => province.coordinates === normalized) || null;
}

function parseCoord(coord) {
    const normalized = String(coord || "").trim().toUpperCase();
    const match = normalized.match(/^([A-Z])(\d+)$/);
    if (!match) {
        return null;
    }

    const row = match[1].charCodeAt(0) - 65;
    const col = Number(match[2]) - 1;
    if (row < 0 || row >= MAP_SIZE || col < 0 || col >= MAP_SIZE) {
        return null;
    }

    return {
        row,
        col,
        coord: normalized
    };
}

function areOrthogonallyAdjacent(coordA, coordB) {
    const a = parseCoord(coordA);
    const b = parseCoord(coordB);
    if (!a || !b) {
        return false;
    }

    const rowDiff = Math.abs(a.row - b.row);
    const colDiff = Math.abs(a.col - b.col);
    return rowDiff + colDiff === 1;
}

function getOwnedProvinces(faction) {
    return gameState.provinces.filter((province) => province.owner === faction);
}

function getFactionAttackTargets(faction) {
    const owned = getOwnedProvinces(faction);
    if (!owned.length) {
        return [];
    }

    return gameState.provinces
        .filter((province) => {
            if (province.owner === faction) {
                return false;
            }

            return owned.some((ownedProvince) => areOrthogonallyAdjacent(ownedProvince.coordinates, province.coordinates));
        })
        .map((province) => province.coordinates);
}

function getFactionDefenseTargets(faction) {
    const owned = getOwnedProvinces(faction);
    if (!owned.length) {
        return [];
    }

    return owned
        .filter((province) => gameState.provinces.some((candidate) => {
            if (candidate.owner === faction) {
                return false;
            }

            return areOrthogonallyAdjacent(candidate.coordinates, province.coordinates);
        }))
        .map((province) => province.coordinates);
}

function assignFactionHomes() {
    const fuegoHome = findProvinceByCoord(HOMES.fuego);
    const hieloHome = findProvinceByCoord(HOMES.hielo);

    if (fuegoHome) {
        fuegoHome.owner = "fuego";
        fuegoHome.defenseCurrent = 14;
        fuegoHome.defenseMax = 14;
    }

    if (hieloHome) {
        hieloHome.owner = "hielo";
        hieloHome.defenseCurrent = 14;
        hieloHome.defenseMax = 14;
    }
}

assignFactionHomes();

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

function safeObject(input) {
    return input && typeof input === "object" ? input : {};
}

function buildPersistenceSnapshot() {
    return {
        _id: "singleton",
        updatedAt: new Date().toISOString(),
        mapSize: MAP_SIZE,
        state: {
            meta: gameState.meta,
            users: gameState.users,
            provinces: gameState.provinces,
            events: gameState.events,
            factionBank
        }
    };
}

function hydrateFromSnapshot(snapshotDoc) {
    const source = safeObject(snapshotDoc?.state);
    const meta = safeObject(source.meta);
    const users = safeObject(source.users);
    const provinces = Array.isArray(source.provinces) ? source.provinces : [];
    const events = Array.isArray(source.events) ? source.events : [];
    const bank = safeObject(source.factionBank);

    gameState.meta = {
        ...gameState.meta,
        ...meta,
        homes: HOMES,
        persistence: "mongodb"
    };

    gameState.users = users;
    gameState.provinces = provinces.length ? provinces : gameState.provinces;
    gameState.events = events.slice(0, MAX_EVENTS);

    factionBank.fuego = Number(bank.fuego || 0);
    factionBank.hielo = Number(bank.hielo || 0);

    if (!Number.isFinite(gameState.meta.roundEndsAt) || gameState.meta.roundEndsAt <= Date.now()) {
        gameState.meta.roundEndsAt = Date.now() + gameState.meta.roundSeconds * 1000;
    }

    assignFactionHomes();
}

async function ensureCollections(db) {
    const existing = await db.listCollections({}, { nameOnly: true }).toArray();
    const names = new Set(existing.map((item) => item.name));

    for (const collectionName of Object.values(COLLECTIONS)) {
        if (!names.has(collectionName)) {
            await db.createCollection(collectionName);
            console.log(`[poc] mongodb collection created: ${collectionName}`);
        }
    }
}

async function initPersistence() {
    if (!MONGODB_URI || !MONGODB_DB) {
        console.warn("[poc] mongodb disabled: missing MONGODB_URI or MONGODB_DB, running in memory mode");
        gameState.meta.persistence = "memory";
        return;
    }

    mongoClient = new MongoClient(MONGODB_URI);
    await mongoClient.connect();
    mongoDb = mongoClient.db(MONGODB_DB);

    await ensureCollections(mongoDb);

    const stateCollection = mongoDb.collection(COLLECTIONS.state);
    const existingSnapshot = await stateCollection.findOne({ _id: "singleton" });

    if (!existingSnapshot) {
        gameState.meta.persistence = "mongodb";
        assignFactionHomes();
        await stateCollection.insertOne(buildPersistenceSnapshot());
        console.log("[poc] mongodb initialized with empty game snapshot");
    } else {
        hydrateFromSnapshot(existingSnapshot);
        console.log("[poc] mongodb state loaded from existing snapshot");
    }

    persistenceReady = true;
}

async function persistStateNow() {
    if (!persistenceReady || !mongoDb) {
        return;
    }

    try {
        await mongoDb.collection(COLLECTIONS.state).updateOne(
            { _id: "singleton" },
            { $set: buildPersistenceSnapshot() },
            { upsert: true }
        );
    } catch (error) {
        console.error(`[poc] mongodb persist error: ${error.message}`);
    }
}

function schedulePersist() {
    if (!persistenceReady || !mongoDb) {
        return;
    }

    if (persistTimer) {
        clearTimeout(persistTimer);
    }

    persistTimer = setTimeout(() => {
        persistTimer = null;
        persistStateNow();
    }, 150);
}

async function persistEvent(event) {
    if (!persistenceReady || !mongoDb) {
        return;
    }

    try {
        await mongoDb.collection(COLLECTIONS.events).insertOne(event);
    } catch (error) {
        console.error(`[poc] mongodb event persist error: ${error.message}`);
    }
}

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
        targets: {
            fuego: {
                attack: getFactionAttackTargets("fuego"),
                defense: getFactionDefenseTargets("fuego")
            },
            hielo: {
                attack: getFactionAttackTargets("hielo"),
                defense: getFactionDefenseTargets("hielo")
            }
        },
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

    // Twitch chat feedback for key events
    if (type === "province_captured") {
        const emoji = extras.attacker === "fuego" ? "🔥" : extras.attacker === "hielo" ? "❄️" : "🏳️";
        sendTwitchMessage && sendTwitchMessage(`${emoji} ¡${extras.attacker?.toUpperCase() || "?"} ha capturado ${extras.province || "?"}!`);
    }
    if (type === "province_attack") {
        const emoji = extras.attacker === "fuego" ? "🔥" : extras.attacker === "hielo" ? "❄️" : "⚔️";
        sendTwitchMessage && sendTwitchMessage(`${emoji} ${extras.attacker?.toUpperCase() || "?"} ataca ${extras.province || "?"} (-${extras.defenseCurrent || "?"} DEF)`);
    }

    persistEvent(event);
    schedulePersist();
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
            attackTarget: null,
            defendTarget: null,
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
        schedulePersist();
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
            player.attackTarget = null;
            player.defendTarget = null;
        }
        pushEvent("system", `${player.displayName} eligio clase ${arg}`);
        emitState();
        schedulePersist();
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
        if (arg === "ataque") {
            player.defendTarget = null;
        } else {
            player.attackTarget = null;
        }
        pushEvent("system", `${player.displayName} se posiciono en ${arg}`);
        emitState();
        schedulePersist();
        return;
    }

    if (action === "atacar") {
        if (!player.faction || player.classType !== "guerrero") {
            pushEvent("command_error", `${player.displayName} necesita ser guerrero para usar !atacar`);
            return;
        }

        const targetProvince = findProvinceByCoord(arg);
        if (!targetProvince) {
            pushEvent("command_error", `${player.displayName} envio celda invalida para atacar: ${arg || "(vacia)"}`);
            return;
        }

        const validTargets = getFactionAttackTargets(player.faction);
        if (!validTargets.includes(targetProvince.coordinates)) {
            pushEvent("command_error", `${player.displayName} no puede atacar ${targetProvince.coordinates}: no es aledana al frente de ${player.faction}`);
            return;
        }

        player.position = "ataque";
        player.attackTarget = targetProvince.coordinates;
        player.defendTarget = null;
        pushEvent("system", `${player.displayName} preparo ataque sobre ${targetProvince.coordinates}`);
        emitState();
        schedulePersist();
        return;
    }

    if (action === "defender") {
        if (!player.faction || player.classType !== "guerrero") {
            pushEvent("command_error", `${player.displayName} necesita ser guerrero para usar !defender`);
            return;
        }

        const targetProvince = findProvinceByCoord(arg);
        if (!targetProvince) {
            pushEvent("command_error", `${player.displayName} envio celda invalida para defender: ${arg || "(vacia)"}`);
            return;
        }

        const validTargets = getFactionDefenseTargets(player.faction);
        if (!validTargets.includes(targetProvince.coordinates)) {
            pushEvent("command_error", `${player.displayName} no puede defender ${targetProvince.coordinates}: no es frontera propia de ${player.faction}`);
            return;
        }

        player.position = "defensa";
        player.defendTarget = targetProvince.coordinates;
        player.attackTarget = null;
        pushEvent("system", `${player.displayName} se posiciono para defender ${targetProvince.coordinates}`);
        emitState();
        schedulePersist();
        return;
    }

    if (action === "objetivos") {
        if (!player.faction) {
            pushEvent("command_error", `${player.displayName} debe unirse a una faccion antes de pedir objetivos`);
            return;
        }

        const attackTargets = getFactionAttackTargets(player.faction);
        const defenseTargets = getFactionDefenseTargets(player.faction);
        pushEvent(
            "command_info",
            `${player.displayName} objetivos ${player.faction} | ataque: ${attackTargets.join(", ") || "ninguno"} | defensa: ${defenseTargets.join(", ") || "ninguno"}`,
            {
                user: player.displayName,
                faction: player.faction,
                attackTargets,
                defenseTargets
            }
        );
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

function resolveRound() {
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
        const players = Object.values(gameState.users).filter(
            (p) => p.faction === attackerFaction && p.classType === "guerrero" && p.position === "ataque"
        );

        const groupedByTarget = {};
        const fallbackTargets = getFactionAttackTargets(attackerFaction);
        players.forEach((player) => {
            const targetCoord = player.attackTarget && fallbackTargets.includes(player.attackTarget)
                ? player.attackTarget
                : fallbackTargets[0];
            if (!targetCoord) {
                return;
            }

            if (!groupedByTarget[targetCoord]) {
                groupedByTarget[targetCoord] = [];
            }
            groupedByTarget[targetCoord].push(player.displayName);
        });

        Object.entries(groupedByTarget).forEach(([targetCoord, attackerNames]) => {
            const target = findProvinceByCoord(targetCoord);
            if (!target || target.owner === attackerFaction) {
                return;
            }

            const defendingFaction = target.owner === "neutral" ? null : target.owner;
            const defenders = defendingFaction
                ? Object.values(gameState.users).filter(
                    (p) => p.faction === defendingFaction
                        && p.classType === "guerrero"
                        && p.position === "defensa"
                        && p.defendTarget === targetCoord
                ).map((p) => p.displayName)
                : [];

            const attackPower = attackerNames.length * 2;
            const defensePower = defenders.length;
            const damage = Math.max(1, attackPower - defensePower);

            target.attackers = attackerNames.slice(0, 15);
            target.defenders = defenders.slice(0, 15);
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
    });

    gameState.meta.roundNumber += 1;
    gameState.meta.roundEndsAt = Date.now() + gameState.meta.roundSeconds * 1000;
    pushEvent("round_end", `Fin de ronda ${gameState.meta.roundNumber - 1}`);
    emitState();
    schedulePersist();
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

function startGameLoop() {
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
}

function startIntegrations() {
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
}

async function bootstrap() {
    try {
        await initPersistence();
    } catch (error) {
        console.error(`[poc] mongodb init error: ${error.message}`);
        console.warn("[poc] falling back to memory mode");
        gameState.meta.persistence = "memory";
    }

    server.listen(APP_PORT, "0.0.0.0", () => {
        console.log(`[poc] server listening on port ${APP_PORT}`);
        startIntegrations();
        startGameLoop();
        pushEvent("system", `Motor de juego iniciado (${gameState.meta.persistence})`);
        emitState();
        schedulePersist();
    });
}

bootstrap();