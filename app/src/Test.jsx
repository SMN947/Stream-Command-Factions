import { useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Billboard, Line, OrbitControls, Text } from '@react-three/drei'
import { io } from 'socket.io-client'

const MAX_MESSAGES = 40
const DEFAULT_WALL_COST = 25
const DEFAULT_WALL_BONUS = 20

function SwordClash({ active, position }) {
    const groupRef = useRef(null)

    useFrame((state, delta) => {
        if (!active || !groupRef.current) {
            return
        }

        const t = state.clock.elapsedTime
        groupRef.current.rotation.y += delta * 2.2
        groupRef.current.position.y = position[1] + Math.sin(t * 4.5) * 0.05
    })

    if (!active) {
        return null
    }

    return (
        <group ref={groupRef} position={position}>
            <mesh rotation={[0, 0, Math.PI / 4]}>
                <boxGeometry args={[0.03, 0.42, 0.03]} />
                <meshStandardMaterial color="#e2e8f0" metalness={0.8} roughness={0.2} emissive="#fb7185" emissiveIntensity={0.2} />
            </mesh>
            <mesh rotation={[0, 0, -Math.PI / 4]}>
                <boxGeometry args={[0.03, 0.42, 0.03]} />
                <meshStandardMaterial color="#e2e8f0" metalness={0.8} roughness={0.2} emissive="#fb7185" emissiveIntensity={0.2} />
            </mesh>
            <mesh position={[0, -0.16, 0]}>
                <sphereGeometry args={[0.05, 10, 10]} />
                <meshStandardMaterial color="#f43f5e" emissive="#e11d48" emissiveIntensity={0.45} />
            </mesh>
        </group>
    )
}

function resolveSocketUrl() {
    if (import.meta.env.VITE_SOCKET_URL) {
        return import.meta.env.VITE_SOCKET_URL
    }

    const protocol = window.location.protocol === 'https:' ? 'https' : 'http'
    return `${protocol}://${window.location.hostname}:3000`
}

function parseCoordinates(value) {
    if (!value || typeof value !== 'string') {
        return { x: -1, y: -1 }
    }

    const match = value.trim().toUpperCase().match(/^([A-Z]+)(\d+)$/)
    if (!match) {
        return { x: -1, y: -1 }
    }

    const letters = match[1]
    const row = Number(match[2]) - 1
    let column = 0
    for (let i = 0; i < letters.length; i += 1) {
        column = column * 26 + (letters.charCodeAt(i) - 64)
    }

    return { x: column - 1, y: row }
}

function coordinateFromGrid(x, y) {
    return `${String.fromCharCode(65 + x)}${y + 1}`
}

function boardPositionFromCoordinate(coordinate, mapSize, y = 0.24) {
    const { x, y: row } = parseCoordinates(coordinate)
    if (x < 0 || row < 0) {
        return null
    }

    return [x - (mapSize / 2) + 0.5, y, row - (mapSize / 2) + 0.5]
}

function getWallStats(province) {
    const current = Number(
        province?.wallDefenseCurrent
        ?? province?.wallCurrent
        ?? province?.wallHp
        ?? 0,
    )
    const max = Number(
        province?.wallDefenseMax
        ?? province?.wallMax
        ?? (current > 0 ? current : 0),
    )
    const level = Number(province?.wallLevel ?? (max > 0 ? 1 : 0))
    const cost = Number(province?.wallCost ?? DEFAULT_WALL_COST)
    const bonus = Number(province?.wallBonus ?? DEFAULT_WALL_BONUS)
    const hasWall = Boolean(province?.hasWall || province?.walls || max > 0 || current > 0)

    return {
        hasWall,
        level,
        current,
        max,
        cost,
        bonus,
    }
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

function ProvinceTile({
    province,
    mapSize,
    highlighted,
    selectedProvince,
    onSelectProvince,
    homes,
}) {
    const { x, y } = parseCoordinates(province?.coordinates)
    const wall = getWallStats(province)
    const attackers = province?.attackers || []
    const owner = province?.owner ?? 'neutral'
    const hpCurrent = Number(province?.defenseCurrent ?? 0)
    const hpMax = Number(province?.defenseMax ?? 1)
    const hpRatio = Math.max(0.08, Math.min(1, hpCurrent / Math.max(hpMax, 1)))

    const size = 0.95
    const tileHeight = 0.15 + hpRatio * 0.5
    const posX = x - (mapSize / 2) + 0.5
    const posZ = y - (mapSize / 2) + 0.5
    const isSelected = selectedProvince === province.coordinates
    const isHighlighted = Boolean(highlighted[province.coordinates])

    let color = '#475569'
    if (owner === 'fuego') {
        color = '#f97316'
    } else if (owner === 'hielo') {
        color = '#22d3ee'
    }

    const emissive = isHighlighted ? '#fb7185' : '#000000'
    const emissiveIntensity = isHighlighted ? 0.8 : 0

    return (
        <group position={[posX, tileHeight / 2, posZ]}>
            <mesh
                onClick={(event) => {
                    event.stopPropagation()
                    onSelectProvince(province.coordinates)
                }}
                castShadow
                receiveShadow
            >
                <boxGeometry args={[size, tileHeight, size]} />
                <meshStandardMaterial
                    color={color}
                    roughness={0.35}
                    metalness={0.15}
                    emissive={emissive}
                    emissiveIntensity={emissiveIntensity}
                />
            </mesh>

            {isSelected && (
                <mesh position={[0, tileHeight / 2 + 0.06, 0]}>
                    <torusGeometry args={[0.42, 0.04, 10, 24]} />
                    <meshStandardMaterial color="#f8fafc" emissive="#ffffff" emissiveIntensity={0.3} />
                </mesh>
            )}

            {wall.hasWall && (
                <mesh position={[0, tileHeight / 2 + 0.04, 0]}>
                    <torusGeometry args={[0.48, 0.05, 10, 24]} />
                    <meshStandardMaterial color="#fbbf24" metalness={0.5} roughness={0.3} emissive="#f59e0b" emissiveIntensity={0.2} />
                </mesh>
            )}

            {(homes?.fuego === province.coordinates || homes?.hielo === province.coordinates) && (
                <mesh position={[0, tileHeight / 2 + 0.08, 0]} rotation={[0, 0, Math.PI / 4]}>
                    <boxGeometry args={[0.18, 0.18, 0.18]} />
                    <meshStandardMaterial color={homes.fuego === province.coordinates ? '#ea580c' : '#0891b2'} />
                </mesh>
            )}

            <Billboard position={[0, tileHeight / 2 + 0.2, 0]} follow>
                <Text
                    fontSize={0.13}
                    color="#e2e8f0"
                    outlineColor="#020617"
                    outlineWidth={0.01}
                    anchorX="center"
                    anchorY="middle"
                >
                    {province.coordinates}
                </Text>
            </Billboard>

            {attackers.length > 0 && (
                <Billboard position={[0, tileHeight / 2 + 0.36, 0]} follow>
                    <Text
                        fontSize={0.09}
                        color="#fda4af"
                        outlineColor="#020617"
                        outlineWidth={0.008}
                        anchorX="center"
                        anchorY="middle"
                        maxWidth={1.7}
                        textAlign="center"
                    >
                        {`ATK: ${attackers.slice(0, 2).join(', ')}${attackers.length > 2 ? ` +${attackers.length - 2}` : ''}`}
                    </Text>
                </Billboard>
            )}

            <SwordClash active={attackers.length > 0} position={[0, tileHeight / 2 + 0.52, 0]} />
        </group>
    )
}

function AttackLinks({ provinces, mapSize, homes }) {
    const links = useMemo(() => {
        const result = []

        provinces.forEach((province) => {
            const attackers = province?.attackers || []
            const owner = province?.owner
            if (!attackers.length || (owner !== 'fuego' && owner !== 'hielo')) {
                return
            }

            const homeCoordinate = homes?.[owner]
            if (!homeCoordinate) {
                return
            }

            const start = boardPositionFromCoordinate(homeCoordinate, mapSize, 0.34)
            const end = boardPositionFromCoordinate(province.coordinates, mapSize, 0.34)
            if (!start || !end) {
                return
            }

            result.push({
                id: `${owner}-${homeCoordinate}-${province.coordinates}`,
                color: owner === 'fuego' ? '#fb923c' : '#22d3ee',
                points: [start, end],
            })
        })

        return result
    }, [homes, mapSize, provinces])

    return (
        <group>
            {links.map((link) => (
                <Line
                    key={link.id}
                    points={link.points}
                    color={link.color}
                    lineWidth={2}
                    dashed
                    dashSize={0.22}
                    gapSize={0.14}
                    transparent
                    opacity={0.85}
                />
            ))}
        </group>
    )
}

function RotatingBoard({ provinces, mapSize, homes, highlighted, selectedProvince, onSelectProvince, autoRotate }) {
    const boardRef = useRef(null)

    useFrame((_, delta) => {
        if (!autoRotate || !boardRef.current) {
            return
        }
        boardRef.current.rotation.y += delta * 0.18
    })

    return (
        <group ref={boardRef}>
            <mesh receiveShadow rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, 0]}>
                <planeGeometry args={[mapSize + 1.2, mapSize + 1.2]} />
                <meshStandardMaterial color="#111827" roughness={0.9} metalness={0.05} />
            </mesh>

            <AttackLinks provinces={provinces} mapSize={mapSize} homes={homes} />

            {provinces.map((province) => (
                <ProvinceTile
                    key={province.coordinates}
                    province={province}
                    mapSize={mapSize}
                    homes={homes}
                    highlighted={highlighted}
                    selectedProvince={selectedProvince}
                    onSelectProvince={onSelectProvince}
                />
            ))}
        </group>
    )
}

function CameraController({ x, y, z }) {
    const { camera } = useThree()

    useEffect(() => {
        camera.position.set(x, y, z)
        camera.updateProjectionMatrix()
    }, [camera, x, y, z])

    return null
}

function ThreeMap({ provinces, mapSize, homes, highlighted, selectedProvince, onSelectProvince, autoRotate }) {
    const [cameraX, setCameraX] = useState(0)
    const [cameraY, setCameraY] = useState(mapSize * 1.35)
    const [cameraZ, setCameraZ] = useState(mapSize * 0.75)
    return (
        <div className="relative min-h-90 flex-1 w-full overflow-hidden rounded-2xl border border-slate-800 bg-slate-950/80">
            <div className="flex justify-between">
                <div>
                    <div>
                        Camera X
                    </div>
                    <div>
                        <input
                            type="range"
                            min={-50}
                            max={50}
                            value={cameraX}
                            onChange={(e) => setCameraX(Number(e.target.value))}
                        />
                    </div>
                </div>
                <div>
                    <div>
                        Camera Y
                    </div>
                    <div>
                        <input
                            type="range"
                            min={-50}
                            max={50}
                            value={cameraY}
                            onChange={(e) => setCameraY(Number(e.target.value))}
                        />
                    </div>
                </div>
                <div>
                    <div>
                        Camera Z
                    </div>
                    <div>
                        <input
                            type="range"
                            min={-50}
                            max={50}
                            value={cameraZ}
                            onChange={(e) => setCameraZ(Number(e.target.value))}
                        />
                    </div>
                </div>
            </div>
            <Canvas
                shadows
                dpr={[1, 1.5]}
                camera={{ position: [cameraX, cameraY, cameraZ], fov: 42 }}
            >
                <CameraController x={cameraX} y={cameraY} z={cameraZ} />
                <color attach="background" args={['#070b14']} />
                <fog attach="fog" args={['#070b14', 4, mapSize * 3]} />

                <ambientLight intensity={0.45} />
                <directionalLight
                    intensity={1.1}
                    position={[6, 10, 5]}
                    castShadow
                    shadow-mapSize-width={1024}
                    shadow-mapSize-height={1024}
                />
                <pointLight intensity={0.6} color="#60a5fa" position={[-6, 5, -3]} />

                <RotatingBoard
                    provinces={provinces}
                    mapSize={mapSize}
                    homes={homes}
                    highlighted={highlighted}
                    selectedProvince={selectedProvince}
                    onSelectProvince={onSelectProvince}
                    autoRotate={autoRotate}
                />

                <OrbitControls
                    enablePan={false}
                    minPolarAngle={0.45}
                    maxPolarAngle={1.35}
                    minDistance={mapSize * 0.7}
                    maxDistance={mapSize * 2.4}
                    target={[0, 0, 0]}
                />
            </Canvas>
        </div>
    )
}

function Test() {
    const socketRef = useRef(null)
    const [status, setStatus] = useState('desconectado')
    const [messages, setMessages] = useState([])
    const [gameState, setGameState] = useState(null)
    const [secondsRemaining, setSecondsRemaining] = useState(0)
    const [highlighted, setHighlighted] = useState({})
    const [selectedProvince, setSelectedProvince] = useState('A1')
    const [pendingEconomy, setPendingEconomy] = useState({})
    const [autoRotate, setAutoRotate] = useState(false)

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

            if ((payload.type === 'province_attack' || payload.type === 'province_captured') && payload.province) {
                setHighlighted((prev) => ({
                    ...prev,
                    [payload.province]: Date.now(),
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
            setPendingEconomy({})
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

    const factions = gameState?.factions || []
    const provinces = gameState?.provinces || []
    const events = gameState?.events || []
    const mapSize = gameState?.meta?.mapSize || 5
    const homes = gameState?.meta?.homes || {}
    const targets = gameState?.targets || {
        fuego: { attack: [], defense: [] },
        hielo: { attack: [], defense: [] },
    }

    const provinceByCoordinate = useMemo(() => {
        const map = new Map()
        provinces.forEach((province) => map.set(province.coordinates, province))
        return map
    }, [provinces])

    const selectedData = provinceByCoordinate.get(selectedProvince) || null
    const selectedWall = getWallStats(selectedData)
    const selectedOwner = selectedData?.owner
    const ownerFaction = factions.find((faction) => faction.id === selectedOwner)
    const ownerGold = Number(ownerFaction?.gold ?? 0)
    const usedGold = Number(pendingEconomy[selectedOwner] ?? 0)
    const availableGold = Math.max(0, ownerGold - usedGold)
    const canBuildWall = Boolean(
        selectedData
        && selectedOwner
        && selectedOwner !== 'neutral'
        && availableGold >= selectedWall.cost,
    )

    const queueWallBuild = () => {
        if (!selectedData) {
            return
        }
        if (!socketRef.current || !socketRef.current.connected) {
            setMessages((prev) => [
                { type: 'error', message: 'Sin conexion Socket.IO para construir muralla' },
                ...prev,
            ].slice(0, MAX_MESSAGES))
            return
        }
        if (!canBuildWall) {
            setMessages((prev) => [
                { type: 'error', message: 'No hay oro suficiente para construir muralla' },
                ...prev,
            ].slice(0, MAX_MESSAGES))
            return
        }

        const command = `muralla ${selectedData.coordinates}`
        socketRef.current.emit('command:send', {
            user: 'overlay_test',
            command,
        })

        setPendingEconomy((prev) => ({
            ...prev,
            [selectedOwner]: Number(prev[selectedOwner] ?? 0) + selectedWall.cost,
        }))

        setMessages((prev) => [
            {
                type: 'overlay_info',
                message: `Orden enviada: !${command} (-${selectedWall.cost} oro ${selectedOwner})`,
            },
            ...prev,
        ].slice(0, MAX_MESSAGES))
    }

    return (
        <div className="h-screen overflow-hidden bg-[#030712] text-slate-100">
            <div className="grid h-full grid-cols-[320px_1fr_360px] grid-rows-[1fr_70px] gap-3 p-3">

                <aside className="space-y-2 overflow-hidden">
                    {factions.map((faction) => {
                        const isFire = faction.id === 'fuego'
                        const pending = Number(pendingEconomy[faction.id] ?? 0)
                        const effectiveGold = Math.max(0, Number(faction.gold ?? 0) - pending)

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
                                            {effectiveGold.toFixed(2)}
                                        </p>
                                        {pending > 0 && (
                                            <p className="text-[10px] text-amber-300">
                                                reservado: -{pending.toFixed(2)}
                                            </p>
                                        )}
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

                <main className="flex min-h-0 flex-col rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
                    <header className="mb-4 flex items-center justify-between rounded-2xl border border-slate-800 bg-slate-900/70 px-6 py-3 backdrop-blur-xl">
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

                    <div className="mb-3 flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/50 px-3 py-2 text-xs">
                        <div className="flex items-center gap-4">
                            <span className="text-slate-300">Provincia seleccionada: <strong className="text-white">{selectedProvince}</strong></span>
                            <span className="text-slate-400">Dueño: <strong className="uppercase text-slate-200">{selectedData?.owner || 'neutral'}</strong></span>
                        </div>

                        <div className="flex items-center gap-4">
                            <span className="text-amber-300">Costo muralla: {selectedWall.cost} oro</span>
                            <span className="text-cyan-300">Barrera: +{selectedWall.bonus} DEF</span>
                            <button
                                type="button"
                                onClick={() => setAutoRotate((prev) => !prev)}
                                className="rounded-lg border border-slate-500/50 bg-slate-700/50 px-3 py-1 font-bold text-slate-200"
                            >
                                Giro: {autoRotate ? 'Auto' : 'Off'}
                            </button>
                            <button
                                type="button"
                                onClick={queueWallBuild}
                                disabled={!canBuildWall}
                                className="rounded-lg border border-amber-400/40 bg-amber-500/20 px-3 py-1 font-bold text-amber-200 disabled:cursor-not-allowed disabled:opacity-40"
                            >
                                Construir Muralla
                            </button>
                        </div>
                    </div>

                    <ThreeMap
                        provinces={provinces}
                        mapSize={mapSize}
                        homes={homes}
                        highlighted={highlighted}
                        selectedProvince={selectedProvince}
                        onSelectProvince={setSelectedProvince}
                        autoRotate={autoRotate}
                    />
                </main>

                <aside className="flex flex-col gap-3 overflow-hidden">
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
                                    help: 'Elige faccion al entrar.',
                                },
                                {
                                    key: 'class',
                                    command: '!clase recolector|guerrero',
                                    example: '!clase guerrero',
                                    help: 'Define tu rol en la faccion.',
                                },
                                {
                                    key: 'position',
                                    command: '!posicion ataque|defensa',
                                    example: '!posicion ataque',
                                    help: 'Solo para clase guerrero.',
                                },
                                {
                                    key: 'wall',
                                    command: '!muralla CELDA',
                                    example: '!muralla C3',
                                    help: 'Gasta economia para crear barrera extra de defensa.',
                                },
                                {
                                    key: 'attack',
                                    command: '!atacar CELDA',
                                    example: '!atacar B2',
                                    help: 'Debe ser celda valida y aledana al frente aliado.',
                                },
                                {
                                    key: 'defend',
                                    command: '!defender CELDA',
                                    example: '!defender A1',
                                    help: 'Defiende frontera propia aledana al enemigo.',
                                },
                                {
                                    key: 'targets',
                                    command: '!objetivos',
                                    example: '!objetivos',
                                    help: 'Muestra celdas de ataque y defensa disponibles.',
                                },
                            ].map((item) => (
                                <div
                                    key={item.key}
                                    className="rounded-lg border border-slate-700 bg-slate-800/70 p-2"
                                >
                                    <div className="flex items-center gap-2 justify-between">
                                        <div className="w-7/12 rounded-md px-2">
                                            <p className="font-mono text-slate-100">{item.command}</p>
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

                    <section className="flex-1 overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
                        <h2 className="mb-3 text-sm font-bold uppercase tracking-wider text-slate-300">
                            Eventos
                        </h2>

                        <div className="h-full space-y-2 overflow-auto pr-1">
                            {messages.map((event, index) => (
                                <div
                                    key={`${event.id || event.type || 'msg'}-${index}`}
                                    className="rounded-xl border border-slate-800 bg-slate-800/50 p-3"
                                >
                                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                        {event.type || 'evento'}
                                    </p>

                                    <p className="mt-1 text-sm text-slate-200">
                                        {event.message || event.text || JSON.stringify(event)}
                                    </p>
                                </div>
                            ))}

                            {messages.length === 0 && events.map((event) => (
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

                            {!messages.length && !events.length && (
                                <div className="rounded-xl border border-dashed border-slate-700 p-4 text-center text-sm text-slate-500">
                                    Sin eventos
                                </div>
                            )}
                        </div>
                    </section>
                </aside>

                <footer className="col-span-3 flex items-center justify-between rounded-2xl border border-slate-800 bg-slate-900/70 px-4 text-xs text-slate-400">
                    <div className="flex items-center gap-6">
                        <span>⚔️ Twitch RTS Interactive</span>
                        <span>Modo test Three.js + Murallas</span>
                    </div>

                    <div className="flex items-center gap-4">
                        <span>SMN947</span>
                        <span>v 0.0.2-test</span>
                    </div>
                </footer>
            </div>
        </div>
    )
}

export default Test
