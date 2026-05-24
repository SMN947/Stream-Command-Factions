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
    <div className="min-h-screen w-full bg-gray-800 text-white pb-20">
      <div className="">
        <p>Estado Conexión: <strong>{status}</strong></p>
        <div className="flex gap-4 w-full justify-between">
          <div>
            Faccion Fuego:
          </div>
          <div>
            Faccion Hielo:
          </div>
        </div>

        <div className="">
          <div className="">
            MAIN SECTION
          </div>
          <div className="fixed bottom-0 left-0 right-0 bg-gray-900 p-4">
            Comandos
            <textarea className="w-full h-32 bg-gray-700 text-white p-2 mb-2" readOnly value={messages.map((item, index) => `${renderMessage(item)}\n`).join('')}></textarea>
          </div>
        </div>
      </div>
    </div>
  )
}

export default App
