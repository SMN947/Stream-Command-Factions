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
  const [message, setMessage] = useState('')
  const [messages, setMessages] = useState([])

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

    socket.on('disconnect', () => {
      setStatus('desconectado')
    })

    socket.on('connect_error', () => {
      setStatus('error')
    })

    return () => {
      socket.off('connect')
      socket.off('stream:event')
      socket.off('disconnect')
      socket.off('connect_error')
      socket.disconnect()
    }
  }, [])

  const sendMessage = () => {
    const text = message.trim()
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
    setMessage('')
  }

  const renderMessage = (item) => {
    if (item.type === 'twitch_command') {
      return `Twitch ${item.user}: ${item.command}`
    }

    return item.text || item.message || JSON.stringify(item)
  }

  return (
    <main style={{ maxWidth: 760, margin: '2rem auto', fontFamily: 'sans-serif' }}>
      <h1>Stream Command Factions</h1>
      <p>Estado Conexión: <strong>{status}</strong></p>

      <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
        <input
          value={message}
          onChange={(event) => setMessage(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              sendMessage()
            }
          }}
          placeholder="Escribe un mensaje para el servidor"
          style={{ flex: 1, padding: '0.6rem' }}
        />
        <button onClick={sendMessage} type="button">Enviar</button>
      </div>

      <section>
        <h2>Mensajes ({messages.length})</h2>
        <ul>
          {messages.map((item, index) => (
            <li key={`${item.at || 'na'}-${index}`}>
              <strong>{item.type || 'message'}:</strong>{' '}
              {renderMessage(item)}
            </li>
          ))}
        </ul>
      </section>
    </main>
  )
}

export default App
