# Documento de Diseño de Juego (GDD)
## *Guerra de Facciones — Twitch Interactive Game*

---

# 📜 Visión General del Proyecto

**Guerra de Facciones** es un videojuego de estrategia territorial en tiempo real diseñado específicamente para transmisiones en vivo en Twitch.

La audiencia deja de ser espectadora pasiva y se convierte en participante activa dentro de una guerra persistente entre dos facciones rivales:

- 🔥 **Fuego**
- ❄️ **Hielo**

Los jugadores interactúan mediante comandos de chat, eligiendo roles, administrando recursos, defendiendo territorios y coordinando ofensivas militares en tiempo real.

El juego corre de manera automatizada mediante ciclos continuos de **60 segundos**, sincronizados entre backend, frontend y chat de Twitch.

La interfaz visual se renderiza directamente en OBS Studio usando una **Browser Source**, permitiendo integrarlo sobre gameplay, cámaras o overlays del streamer.

---

# 🗺️ Sistema de Mapa y Territorio

El mundo del juego está representado mediante una cuadrícula bidimensional.

Ejemplos:

- `5x5`
- `10x10`
- Escalable dinámicamente

Cada celda representa una **Provincia**.

---

## 📦 Modelo de Datos de Provincia

Cada provincia contiene:

| Propiedad | Descripción |
|---|---|
| `coordenadas` | Identificador único (`A1`, `B3`, `C7`) |
| `owner` | Facción dueña (`Fuego`, `Hielo`, `Neutral`) |
| `defensaActual` | HP actual de la provincia |
| `defensaMaxima` | HP máximo |
| `oroPasivo` | Recursos generados por ciclo |
| `estadoAsedio` | Información del conflicto actual |
| `atacantes` | Guerreros ofensivos asignados |
| `defensores` | Guerreros defensivos asignados |

---

# 👥 Sistema de Usuarios y Clases

Cuando un espectador interactúa por primera vez:

1. Se registra usando su `Twitch User ID`
2. Elige:
   - Facción
   - Clase

La información queda persistida en base de datos.

---

# ⚔️ Comandos de Registro

```bash
!unirse fuego
!unirse hielo

!clase recolector
!clase guerrero
```

---

# 🌾 Clase: Recolector

Los recolectores sostienen la economía de guerra.

No participan directamente en combate.

---

## 💰 Producción Pasiva

Cada ciclo de 30 segundos:

```math
+1 Oro
```

aportado automáticamente al tesoro global de la facción.

---

# ⚔️ Clase: Guerrero

## 📍 Comandos de Posicionamiento

```bash
!posicion ataque
!posicion defensa
```

---

# ⏳ Game Loop Principal

El núcleo del juego funciona mediante un temporizador global:

```text
30 → 0 segundos
```

---

# 🏗️ Arquitectura Técnica

## Backend

- Node.js
- Express
- TypeScript
- Socket.io
- MongoDB
- Mongoose

---

## Frontend

- React
- Vite
- Tailwind CSS

---

# 🎥 Integración OBS Studio

OBS consume la interfaz mediante Browser Source:

```text
https://overlay.midominio.com
```

Con fondo transparente:

```css
background: transparent;
```

---

# 🚀 Resultado Esperado

Una experiencia altamente interactiva donde:

- el streamer actúa como narrador,
- el chat se transforma en ejército,
- y cada transmisión evoluciona según las decisiones colectivas de la audiencia.



# ⚡ Ejecución

- terminal 1: `npm run server`
- terminal 2: `./startRenderer.sh `
- terminal 3: `./startStream.sh `