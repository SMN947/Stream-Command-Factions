import { useEffect, useRef, useState } from 'react'
import { io } from 'socket.io-client'

const MAX_MESSAGES = 40

function resolveSocketUrl() {
    if (import.meta.env.VITE_SOCKET_URL) {
        return import.meta.env.VITE_SOCKET_URL
    }

    const protocol = window.location.protocol === 'https:' ? 'https' : 'http'
    return `${protocol}://${window.location.hostname}:3000`
}


function Stat({ label, value, accent }) {
    return (
        <div className="rounded-xl border border-slate-800 bg-slate-800/50 py-2 px-3">
            <p className="text-[10px] uppercase tracking-wider text-slate-500">
                {label}
            </p>
            <p
                className={`
                    text-xl font-black
                    ${accent === 'emerald' ? 'text-emerald-400' : ''}
                    ${accent === 'rose' ? 'text-rose-400' : ''}
                `}
            >
                {value}
            </p>
        </div>
    )
}

function CombatStat({ label, value, color }) {
    return (
        <div className="rounded-xl border border-slate-800 bg-slate-950/50 py-2 px-3 text-center">
            <p className="text-[10px] uppercase tracking-widest text-slate-500">
                {label}
            </p>

            <p className={`mt-1 text-2xl font-black ${color}`}>
                {value}
            </p>
        </div>
    )
}

function TargetGroup({ title, targets, color }) {
    return (
        <div className="rounded-xl border border-slate-800 bg-slate-950/40 p-3">
            <p className="mb-2 text-[10px] font-bold uppercase tracking-widest text-slate-500">
                {title}
            </p>

            <div className="flex flex-wrap gap-2">
                {targets?.length ? (
                    targets.map((target) => (
                        <span
                            key={target}
                            className={`
                                rounded-md px-2 py-1 text-xs font-bold
                                ${color === 'rose'
                                    ? 'bg-rose-500/20 text-rose-300'
                                    : 'bg-cyan-500/20 text-cyan-300'
                                }
                            `}
                        >
                            {target}
                        </span>
                    ))
                ) : (
                    <span className="text-xs text-slate-600">
                        Ninguno
                    </span>
                )}
            </div>
        </div>
    )
}

function App() {
    const socketRef = useRef(null)
    const [status, setStatus] = useState('desconectado')
    const [chatMessage, setChatMessage] = useState('')
    const [commandUser, setCommandUser] = useState('viewer_demo')
    const [commandText, setCommandText] = useState('unirse fuego')
    const [messages, setMessages] = useState([])
    const [gameState, setGameState] = useState(null)
    const [secondsRemaining, setSecondsRemaining] = useState(0)
    const [highlighted, setHighlighted] = useState({})

    useEffect(() => {
        const socketUrl = resolveSocketUrl()
        setStatus('conectando')

        const socket = io(socketUrl, {
            transports: ['websocket'],
            reconnection: true,
            reconnectionDelay: 1000,
        })
        socketRef.current = socket

        socket.on('connect', () => {
            setStatus('conectado')
        })

        socket.on('stream:event', (payload) => {
            setMessages((prev) => [payload, ...prev].slice(0, MAX_MESSAGES))

            // Highlight province on attack/capture
            if ((payload.type === 'province_attack' || payload.type === 'province_captured') && payload.province) {
                setHighlighted((prev) => ({
                    ...prev,
                    [payload.province]: Date.now()
                }))
                setTimeout(() => {
                    setHighlighted((prev) => {
                        const copy = { ...prev }
                        delete copy[payload.province]
                        return copy
                    })
                }, 2200)
            }
        })

        socket.on('game:state', (payload) => {
            setGameState(payload)
            setSecondsRemaining(payload?.meta?.secondsRemaining ?? 0)
        })

        socket.on('game:timer', (payload) => {
            setSecondsRemaining(payload?.secondsRemaining ?? 0)
        })

        socket.on('disconnect', () => {
            setStatus('desconectado')
        })

        socket.on('connect_error', () => {
            setStatus('error')
        })

        return () => {
            socket.off('connect')
            socket.off('stream:event')
            socket.off('game:state')
            socket.off('game:timer')
            socket.off('disconnect')
            socket.off('connect_error')
            socket.disconnect()
        }
    }, [])

    const sendChat = () => {
        const text = chatMessage.trim()
        if (!text) {
            return
        }

        if (!socketRef.current || !socketRef.current.connected) {
            setMessages((prev) => [{ type: 'error', message: 'Sin conexion Socket.IO' }, ...prev].slice(0, MAX_MESSAGES))
            return
        }

        socketRef.current.emit('chat:send', {
            from: 'react-app',
            text,
        })
        setChatMessage('')
    }

    const sendCommand = () => {
        const user = commandUser.trim()
        const command = commandText.trim().replace(/^!/, '')
        if (!user || !command) {
            return
        }

        if (!socketRef.current || !socketRef.current.connected) {
            return
        }

        socketRef.current.emit('command:send', {
            user,
            command,
        })
    }

    const renderMessage = (item) => {
        if (item.type === 'twitch_command') {
            return `Twitch ${item.user}: ${item.command}`
        }

        return item.text || item.message || JSON.stringify(item)
    }

    const provinceClassName = (owner) => {
        if (owner === 'fuego') return 'bg-orange-500/90 border-orange-300'
        if (owner === 'hielo') return 'bg-cyan-500/90 border-cyan-200'
        return 'bg-slate-700/80 border-slate-500'
    }

    const factions = gameState?.factions || []
    const provinces = gameState?.provinces || []
    const events = gameState?.events || []
    const mapSize = gameState?.meta?.mapSize || 5
    const homes = gameState?.meta?.homes || {}
    const targets = gameState?.targets || {
        fuego: { attack: [], defense: [] },
        hielo: { attack: [], defense: [] },
    }

    return (
        <div className="h-screen overflow-hidden bg-[#030712] text-slate-100">
            <div className="grid h-full grid-cols-[320px_1fr_360px] grid-rows-[1fr_70px] gap-3 p-3">

                {/* LEFT PANEL */}
                <aside className="space-y-2 overflow-hidden">
                    {factions.map((faction) => {
                        const isFire = faction.id === 'fuego'

                        return (
                            <div
                                key={faction.id}
                                className={`
                                relative overflow-hidden rounded-2xl border p-2
                                ${isFire
                                        ? 'border-orange-500/30 bg-orange-500/10'
                                        : 'border-cyan-500/30 bg-cyan-500/10'
                                    }
                            `}
                            >
                                <div className="flex items-start justify-between">
                                    <div>
                                        <h2 className="text-xl font-black uppercase">
                                            {faction.name}
                                        </h2>

                                        <p className="mt-1 text-xs text-slate-400">
                                            Base: {homes[faction.id] || 'N/A'}
                                        </p>
                                    </div>

                                    <div className="text-right">
                                        <p className="text-xs text-slate-500">
                                            Oro
                                        </p>

                                        <p className="text-2xl font-black text-yellow-400">
                                            {faction.gold.toFixed(2)}
                                        </p>
                                    </div>
                                </div>

                                <div className="mt-2 grid grid-cols-2 gap-2">
                                    <Stat
                                        label="Usuarios"
                                        value={faction.users}
                                    />

                                    <Stat
                                        label="Provincias"
                                        value={faction.provinces}
                                    />

                                    <Stat
                                        label="Recolectores"
                                        value={faction.collectors}
                                        accent="emerald"
                                    />

                                    <Stat
                                        label="Guerreros"
                                        value={faction.warriors}
                                        accent="rose"
                                    />
                                </div>

                                <div className="mt-2 grid grid-cols-2 gap-2">
                                    <CombatStat
                                        label="ATK"
                                        value={faction.attack}
                                        color="text-rose-400"
                                    />

                                    <CombatStat
                                        label="DEF"
                                        value={faction.defense}
                                        color="text-cyan-400"
                                    />
                                </div>

                                <div className="mt-2 space-y-2">
                                    <TargetGroup
                                        title="Ataque"
                                        targets={targets[faction.id]?.attack}
                                        color="rose"
                                    />

                                    <TargetGroup
                                        title="Defensa"
                                        targets={targets[faction.id]?.defense}
                                        color="cyan"
                                    />
                                </div>
                            </div>
                        )
                    })}
                </aside>

                {/* MAP */}
                <main className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
                    {/* HEADER */}
                    <header className="col-span-3 flex items-center justify-between rounded-2xl border border-slate-800 bg-slate-900/70 px-6 backdrop-blur-xl">
                        <div className="flex items-center gap-6">
                            <div>
                                <h1 className="text-2xl font-black tracking-wider uppercase">
                                    Guerra de Facciones
                                </h1>

                                <div className="mt-1 flex items-center gap-4 text-sm text-slate-400">
                                    <span>
                                        Estado:
                                        <strong className="ml-1 text-emerald-400">
                                            {status}
                                        </strong>
                                    </span>

                                    <span>
                                        Ronda:
                                        <strong className="ml-1 text-white">
                                            {gameState?.meta?.roundNumber || 1}
                                        </strong>
                                    </span>
                                </div>
                            </div>
                        </div>

                        <div className="flex items-center gap-6">
                            <div className="text-right">
                                <p className="text-xs uppercase tracking-widest text-slate-500">
                                    Tiempo restante
                                </p>

                                <p className="text-3xl font-black tabular-nums text-cyan-400">
                                    {secondsRemaining}s
                                </p>
                            </div>
                        </div>
                    </header>

                    <div
                        className="grid h-[calc(100%-80px)] gap-2 mt-4"
                        style={{
                            gridTemplateColumns: `repeat(${mapSize}, minmax(0, 1fr))`,
                        }}
                    >
                        {provinces.map((province) => {
                            const isFire = province.owner === 'fuego'
                            const isIce = province.owner === 'hielo'
                            const isHighlighted = highlighted[province.coordinates]
                            const attackers = province.attackers || []
                            const defenders = province.defenders || []

                            return (
                                <div
                                    key={province.coordinates}
                                    className={`
                                        relative overflow-hidden rounded-xl border p-2
                                        transition-all duration-200 hover:scale-[1.03]
                                        ${isFire
                                            ? 'border-orange-400/50 bg-orange-500/20'
                                            : isIce
                                                ? 'border-cyan-400/50 bg-cyan-500/20'
                                                : 'border-slate-700 bg-slate-800/70'
                                        }
                                        ${isHighlighted ? 'ring-4 ring-rose-400/80 z-10 animate-pulse' : ''}
                                    `}
                                    title={`Owner: ${province.owner}\nHP: ${province.defenseCurrent}/${province.defenseMax}\nAtacantes: ${attackers.join(', ') || 'Ninguno'}\nDefensores: ${defenders.join(', ') || 'Ninguno'}`}
                                >
                                    <div className="flex items-start justify-between">
                                        <p className="font-black">
                                            {province.coordinates}
                                        </p>

                                        <p className="text-[10px] uppercase text-slate-300">
                                            {province.owner}
                                        </p>
                                    </div>

                                    <div className="mt-3">
                                        <div className="mb-1 flex justify-between text-[10px]">
                                            <span>DEF</span>

                                            <span>
                                                {province.defenseCurrent}/
                                                {province.defenseMax}
                                            </span>
                                        </div>

                                        <div className="h-2 overflow-hidden rounded-full bg-black/40">
                                            <div
                                                className={`
                                                    h-full rounded-full
                                                    ${isFire
                                                        ? 'bg-orange-400'
                                                        : isIce
                                                            ? 'bg-cyan-400'
                                                            : 'bg-slate-500'
                                                    }
                                                `}
                                                style={{
                                                    width: `${(province.defenseCurrent / province.defenseMax) * 100}%`,
                                                }}
                                            />
                                        </div>
                                    </div>

                                    {attackers.length > 0 && (
                                        <div className="absolute top-1 left-1 text-[10px] text-rose-300">
                                            ATK: {attackers.slice(0, 2).join(', ')}{attackers.length > 2 ? '…' : ''}
                                        </div>
                                    )}
                                    {defenders.length > 0 && (
                                        <div className="absolute top-1 right-1 text-[10px] text-cyan-300">
                                            DEF: {defenders.slice(0, 2).join(', ')}{defenders.length > 2 ? '…' : ''}
                                        </div>
                                    )}

                                    {homes.fuego === province.coordinates && (
                                        <div className="absolute bottom-1 left-1 rounded bg-orange-500 px-1 text-[9px] font-bold">
                                            HOME
                                        </div>
                                    )}

                                    {homes.hielo === province.coordinates && (
                                        <div className="absolute bottom-1 left-1 rounded bg-cyan-500 px-1 text-[9px] font-bold">
                                            HOME
                                        </div>
                                    )}
                                </div>
                            )
                        })}
                    </div>
                </main>

                {/* RIGHT PANEL */}
                <aside className="flex flex-col gap-3 overflow-hidden">

                    {/* COMMANDS */}
                    <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
                        <h2 className="mb-3 text-sm font-bold uppercase tracking-wider text-slate-300">
                            Comandos
                        </h2>

                        <div className="space-y-2 text-xs">
                            {[
                                {
                                    key: 'join',
                                    command: '!unirse fuego|hielo',
                                    example: '!unirse fuego',
                                    help: 'Elige faccion al entrar.'
                                },
                                {
                                    key: 'class',
                                    command: '!clase recolector|guerrero',
                                    example: '!clase guerrero',
                                    help: 'Define tu rol en la faccion.'
                                },
                                {
                                    key: 'position',
                                    command: '!posicion ataque|defensa',
                                    example: '!posicion ataque',
                                    help: 'Solo para clase guerrero.'
                                },
                                {
                                    key: 'attack',
                                    command: '!atacar CELDA',
                                    example: '!atacar B2',
                                    help: 'Debe ser celda valida y aledana al frente aliado.'
                                },
                                {
                                    key: 'defend',
                                    command: '!defender CELDA',
                                    example: '!defender A1',
                                    help: 'Defiende frontera propia aledana al enemigo.'
                                },
                                {
                                    key: 'targets',
                                    command: '!objetivos',
                                    example: '!objetivos',
                                    help: 'Muestra celdas de ataque y defensa disponibles.'
                                },
                            ].map((item) => (
                                <div
                                    key={item.key}
                                    className="rounded-lg border border-slate-700 bg-slate-800/70 p-2"
                                >
                                    <div className="flex items-center gap-2 justify-between">
                                        <div className="w-7/12 rounded-md px-2">
                                            <p className="font-mono text-slate-100 ">{item.command}</p>
                                            <p className="mt-1 text-[11px] text-slate-400">{item.help}</p>
                                        </div>
                                        <div className="border border-gray-50/40 w-5/12 rounded-md px-2 py-3">
                                            <p className="mt-1 font-mono text-[11px] text-cyan-300">Ej: {item.example}</p>
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </section>

                    {/* EVENTS */}
                    <section className="flex-1 overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
                        <h2 className="mb-3 text-sm font-bold uppercase tracking-wider text-slate-300">
                            Eventos
                        </h2>

                        <div className="h-full space-y-2 overflow-auto pr-1">
                            {events.map((event) => (
                                <div
                                    key={event.id}
                                    className="rounded-xl border border-slate-800 bg-slate-800/50 p-3"
                                >
                                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                        {event.type}
                                    </p>

                                    <p className="mt-1 text-sm text-slate-200">
                                        {event.message}
                                    </p>
                                </div>
                            ))}

                            {!events.length && (
                                <div className="rounded-xl border border-dashed border-slate-700 p-4 text-center text-sm text-slate-500">
                                    Sin eventos
                                </div>
                            )}
                        </div>
                    </section>
                </aside>

                {/* FOOTER */}
                <footer className="col-span-3 flex items-center justify-between rounded-2xl border border-slate-800 bg-slate-900/70 px-4 text-xs text-slate-400">
                    <div className="flex items-center gap-6">
                        <span>⚔️ Twitch RTS Interactive</span>
                        <span>Socket.IO Real-Time</span>
                    </div>

                    <div className="flex items-center gap-4">
                        <span>!atacar A1</span>
                        <span>!defender B2</span>
                        <span>!objetivos</span>
                    </div>
                </footer>
            </div>
        </div>
    )
}

export default App
