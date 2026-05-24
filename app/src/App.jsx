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

function App() {
  const socketRef = useRef(null)
  const [status, setStatus] = useState('desconectado')
  const [chatMessage, setChatMessage] = useState('')
  const [commandUser, setCommandUser] = useState('viewer_demo')
  const [commandText, setCommandText] = useState('unirse fuego')
  const [messages, setMessages] = useState([])
  const [gameState, setGameState] = useState(null)
  const [secondsRemaining, setSecondsRemaining] = useState(0)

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
    <div className="min-h-screen w-full bg-slate-950 text-slate-100 p-4 md:p-8">
      <div className="max-w-7xl mx-auto space-y-6">
        <header className="rounded-xl bg-slate-900/70 border border-slate-700 p-4 md:p-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 lg:gap-8">
            <div>
              <h1 className="text-2xl md:text-3xl font-bold tracking-wide">Guerra de Facciones</h1>
              <p className="text-sm text-slate-300 mt-2">Socket.IO: <strong>{status}</strong></p>
              <p className="text-sm text-slate-300">Ronda: <strong>{gameState?.meta?.roundNumber || 1}</strong> | Tiempo restante: <strong>{secondsRemaining}s</strong></p>
              <p className="text-xs text-slate-400 mt-1">Persistencia actual: memoria (lista para migrar a MongoDB/Mongoose)</p>
            </div>

            <div className="rounded-lg border border-slate-700 bg-slate-950/60 p-3">
              <p className="text-xs uppercase tracking-wide text-slate-400 mb-2">Comandos Disponibles</p>
              <div className="text-sm text-slate-200 space-y-1">
                <p>!unirse fuego</p>
                <p>!unirse hielo</p>
                <p>!clase recolector</p>
                <p>!clase guerrero</p>
                <p>!posicion ataque</p>
                <p>!posicion defensa</p>
                <p>!atacar A1</p>
                <p>!defender A1</p>
                <p>!objetivos</p>
              </div>
            </div>
          </div>
        </header>

        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {factions.map((faction) => (
            <article key={faction.id} className="rounded-xl border border-slate-700 bg-slate-900/70 p-4">
              <h2 className="text-lg font-semibold capitalize">{faction.name}</h2>
              <p className="text-sm">Home: <strong>{homes[faction.id] || 'N/A'}</strong></p>
              <p className="text-sm">Oro: <strong>{faction.gold}</strong></p>
              <p className="text-sm">Usuarios: <strong>{faction.users}</strong></p>
              <p className="text-sm">Recolectores: <strong>{faction.collectors}</strong></p>
              <p className="text-sm">Guerreros: <strong>{faction.warriors}</strong> (Ataque {faction.attack} / Defensa {faction.defense})</p>
              <p className="text-sm">Provincias: <strong>{faction.provinces}</strong></p>
              <p className="text-xs mt-1 text-slate-300">Objetivos ataque: {(targets[faction.id]?.attack || []).join(', ') || 'ninguno'}</p>
              <p className="text-xs text-slate-300">Objetivos defensa: {(targets[faction.id]?.defense || []).join(', ') || 'ninguno'}</p>
            </article>
          ))}
        </section>

        <section className="rounded-xl border border-slate-700 bg-slate-900/70 p-4">
          <h2 className="text-lg font-semibold mb-3">Mapa de provincias</h2>
          <div
            className="grid gap-2"
            style={{ gridTemplateColumns: `repeat(${mapSize}, minmax(0, 1fr))` }}
          >
            {provinces.map((province) => (
              <div
                key={province.coordinates}
                className={`rounded-md border p-2 text-xs ${provinceClassName(province.owner)}`}
                title={`Owner: ${province.owner} | HP: ${province.defenseCurrent}/${province.defenseMax}`}
              >
                <p className="font-semibold">{province.coordinates}</p>
                {homes.fuego === province.coordinates && <p className="text-[10px] text-orange-100">HOME FUEGO</p>}
                {homes.hielo === province.coordinates && <p className="text-[10px] text-cyan-100">HOME HIELO</p>}
                <p>{province.owner}</p>
                <p>HP {province.defenseCurrent}/{province.defenseMax}</p>
              </div>
            ))}
          </div>
          <p className="text-xs text-slate-400 mt-3">Comandos Twitch nuevos: !atacar A1, !defender A1, !objetivos</p>
        </section>

        {/* <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <article className="rounded-xl border border-slate-700 bg-slate-900/70 p-4 space-y-3">
            <h2 className="text-lg font-semibold">Simular comando (web)</h2>
            <div className="flex flex-col gap-2">
              <input
                className="bg-slate-800 border border-slate-600 rounded px-3 py-2"
                value={commandUser}
                onChange={(event) => setCommandUser(event.target.value)}
                placeholder="usuario"
              />
              <input
                className="bg-slate-800 border border-slate-600 rounded px-3 py-2"
                value={commandText}
                onChange={(event) => setCommandText(event.target.value)}
                placeholder="unirse fuego | clase recolector | posicion ataque"
              />
              <button className="bg-emerald-600 hover:bg-emerald-500 rounded px-3 py-2" onClick={sendCommand} type="button">
                Enviar comando
              </button>
            </div>
          </article>

          <article className="rounded-xl border border-slate-700 bg-slate-900/70 p-4 space-y-3">
            <h2 className="text-lg font-semibold">Chat libre</h2>
            <div className="flex gap-2">
              <input
                className="flex-1 bg-slate-800 border border-slate-600 rounded px-3 py-2"
                value={chatMessage}
                onChange={(event) => setChatMessage(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') sendChat()
                }}
                placeholder="Mensaje para broadcast"
              />
              <button className="bg-indigo-600 hover:bg-indigo-500 rounded px-4 py-2" onClick={sendChat} type="button">Enviar</button>
            </div>
          </article>
        </section> */}

        <section className="grid grid-cols-1 gap-4 pb-10">
          <article className="rounded-xl border border-slate-700 bg-slate-900/70 p-4">
            <h2 className="text-lg font-semibold mb-2">Eventos del juego</h2>
            <div className="max-h-72 overflow-auto text-sm space-y-1">
              {events.map((event) => (
                <p key={event.id} className="border-b border-slate-800 pb-1">
                  <strong className="uppercase text-xs text-slate-400">{event.type}</strong> {event.message}
                </p>
              ))}
              {!events.length && <p className="text-slate-400">Sin eventos aun.</p>}
            </div>
          </article>

          {/* <article className="rounded-xl border border-slate-700 bg-slate-900/70 p-4">
            <h2 className="text-lg font-semibold mb-2">Feed Socket</h2>
            <textarea
              className="w-full h-72 bg-slate-950 border border-slate-700 rounded p-2 text-xs"
              readOnly
              value={messages.map((item) => `${renderMessage(item)}\n`).join('')}
            />
          </article> */}
        </section>
      </div>
    </div>
  )
}

export default App
