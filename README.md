# 💬 WhatsApp Clone

A full-stack WhatsApp Web clone built with **FastAPI** (Python) + **React** (Vite).

## Tech Stack

| Layer     | Technology                          |
|-----------|-------------------------------------|
| Backend   | Python · FastAPI · WebSockets       |
| Database  | SQLite (auto-created on first run)  |
| Frontend  | React 18 · Vite                     |
| Realtime  | WebSocket (native browser API)      |

## Features

- 💬 **Real-time messaging** via WebSocket
- 🟢 **Online presence** indicators
- ✍️ **Typing indicators** (live, per-contact)
- ✓✓ **Read receipts**
- 🔔 **Unread message badges**
- 😊 **Emoji picker**
- 📋 **Chat history** persisted in SQLite
- 🔄 **Auto-reply simulation** per contact
- 🔍 **Contact search**
- 📡 **REST fallback** if WebSocket disconnects

## Project Structure

```
whatsapp_clone/
├── backend/
│   ├── main.py            ← FastAPI app (REST + WebSocket)
│   ├── requirements.txt
│   └── whatsapp.db        ← SQLite DB (auto-generated)
├── frontend/
│   ├── src/
│   │   ├── App.jsx        ← Main React component
│   │   └── main.jsx       ← Entry point
│   ├── index.html
│   ├── vite.config.js
│   └── package.json
├── start.sh               ← One-command startup
└── README.md
```

## Quick Start

### Option 1 — One command
```bash
chmod +x start.sh
./start.sh
```
Then open http://localhost:3000

### Option 2 — Manual

**Backend:**
```bash
cd backend
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

**Frontend (new terminal):**
```bash
cd frontend
npm install
npm run dev
```

## API Reference

| Method | Endpoint                  | Description                    |
|--------|---------------------------|--------------------------------|
| GET    | `/users`                  | List all contacts              |
| GET    | `/messages/{contact_id}`  | Get chat history with contact  |
| GET    | `/unread-counts`          | Unread count per contact       |
| POST   | `/messages`               | Send message (REST fallback)   |
| WS     | `/ws/{user_id}`           | WebSocket connection           |
| GET    | `/docs`                   | Swagger UI                     |

## WebSocket Message Types

```json
// Send a message
{ "type": "message", "receiver_id": "u1", "text": "Hello!" }

// Typing indicator
{ "type": "typing", "receiver_id": "u1", "typing": true }

// Mark messages read
{ "type": "read", "contact_id": "u1" }
```

## Extending

- **Add authentication**: Use FastAPI's `Depends` with JWT tokens
- **Real users**: Replace the seed contacts with a registration/login flow
- **File sharing**: Add a `/upload` endpoint with FastAPI's `UploadFile`
- **Push notifications**: Integrate Firebase FCM
- **Production DB**: Swap SQLite for PostgreSQL with SQLAlchemy/asyncpg
- **Deploy**: Docker Compose with nginx reverse proxy
