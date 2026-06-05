from fastapi import FastAPI, WebSocket, WebSocketDisconnect, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import Optional
import json
import uuid
import sqlite3
import asyncio
from datetime import datetime
from contextlib import asynccontextmanager

# ─── DB setup ────────────────────────────────────────────────────────────────

def get_db():
    conn = sqlite3.connect("whatsapp.db", check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn

def init_db():
    db = get_db()
    db.executescript("""
        CREATE TABLE IF NOT EXISTS users (
            id   TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            avatar TEXT NOT NULL,
            color TEXT NOT NULL,
            status TEXT DEFAULT 'Hey there! I am using WhatsApp',
            online INTEGER DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS messages (
            id         TEXT PRIMARY KEY,
            sender_id  TEXT NOT NULL,
            receiver_id TEXT NOT NULL,
            text       TEXT NOT NULL,
            timestamp  TEXT NOT NULL,
            read       INTEGER DEFAULT 0
        );

        INSERT OR IGNORE INTO users VALUES
            ('u1','Riya Sharma',  'RS','#d97706','online 🟢', 1),
            ('u2','Arjun Mehta', 'AM','#0284c7','last seen today at 11:00 AM', 0),
            ('u3','Priya Joshi', 'PJ','#db2777','online 🟢', 1),
            ('u4','Dev Team 🚀', 'DT','#7c3aed','5 members', 0),
            ('u5','Mom 👩‍👧',      'M', '#059669','last seen today at 8:30 AM', 0),
            ('me','You',         'P', '#00a884','online', 1);
    """)
    # Seed some messages
    seed = [
        ("u1","me","Hey! Did you see the new update?","12:30 PM"),
        ("me","u1","No, what happened?","12:31 PM"),
        ("u1","me","WhatsApp added some really cool features 🔥","12:33 PM"),
        ("me","u1","Oh nice! Will check it out","12:40 PM"),
        ("u1","me","Haha yes! 😂","12:45 PM"),
        ("u2","me","Good morning! Ready for today's standup?","9:00 AM"),
        ("me","u2","Morning! Yes, will be there in 5","9:03 AM"),
        ("u2","me","Cool. Also, meeting at 3?","11:52 AM"),
        ("me","u3","Hey, are you free this weekend?","Yesterday"),
        ("u3","me","Sure, sounds great! 👍","Yesterday"),
        ("u4","me","Guys, the PR is ready for review","Yesterday"),
        ("me","u4","On it! Will check in 10 mins","Yesterday"),
        ("u4","me","Build passed ✅","Yesterday"),
        ("me","u5","Morning mom! All good here","8:00 AM"),
        ("u5","me","Okay beta 🙏","8:30 AM"),
    ]
    for s, r, t, ts in seed:
        mid = str(uuid.uuid4())
        try:
            db.execute(
                "INSERT OR IGNORE INTO messages (id,sender_id,receiver_id,text,timestamp) VALUES (?,?,?,?,?)",
                (mid, s, r, t, ts)
            )
        except Exception:
            pass
    db.commit()
    db.close()

# ─── Connection manager ───────────────────────────────────────────────────────

class ConnectionManager:
    def __init__(self):
        self.active: dict[str, WebSocket] = {}  # user_id -> websocket

    async def connect(self, user_id: str, ws: WebSocket):
        await ws.accept()
        self.active[user_id] = ws
        db = get_db()
        db.execute("UPDATE users SET online=1 WHERE id=?", (user_id,))
        db.commit()
        db.close()

    def disconnect(self, user_id: str):
        self.active.pop(user_id, None)
        db = get_db()
        db.execute("UPDATE users SET online=0 WHERE id=?", (user_id,))
        db.commit()
        db.close()

    async def send_to(self, user_id: str, payload: dict):
        ws = self.active.get(user_id)
        if ws:
            try:
                await ws.send_json(payload)
            except Exception:
                pass

    async def broadcast(self, payload: dict):
        for ws in list(self.active.values()):
            try:
                await ws.send_json(payload)
            except Exception:
                pass

manager = ConnectionManager()

# ─── App ─────────────────────────────────────────────────────────────────────

@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    yield

app = FastAPI(title="WhatsApp Clone API", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# ─── REST endpoints ───────────────────────────────────────────────────────────

@app.get("/users")
def list_users():
    db = get_db()
    rows = db.execute("SELECT * FROM users WHERE id != 'me'").fetchall()
    db.close()
    return [dict(r) for r in rows]

@app.get("/messages/{contact_id}")
def get_messages(contact_id: str):
    db = get_db()
    rows = db.execute("""
        SELECT * FROM messages
        WHERE (sender_id=? AND receiver_id='me')
           OR (sender_id='me' AND receiver_id=?)
        ORDER BY rowid ASC
    """, (contact_id, contact_id)).fetchall()
    # mark as read
    db.execute("""
        UPDATE messages SET read=1
        WHERE sender_id=? AND receiver_id='me' AND read=0
    """, (contact_id,))
    db.commit()
    db.close()
    return [dict(r) for r in rows]

@app.get("/unread-counts")
def unread_counts():
    db = get_db()
    rows = db.execute("""
        SELECT sender_id, COUNT(*) as cnt
        FROM messages
        WHERE receiver_id='me' AND read=0
        GROUP BY sender_id
    """).fetchall()
    db.close()
    return {r["sender_id"]: r["cnt"] for r in rows}

class SendMessage(BaseModel):
    receiver_id: str
    text: str

@app.post("/messages")
async def send_message_rest(body: SendMessage):
    """REST fallback for sending a message."""
    msg_id = str(uuid.uuid4())
    now = datetime.now().strftime("%I:%M %p").lstrip("0")
    db = get_db()
    db.execute(
        "INSERT INTO messages (id,sender_id,receiver_id,text,timestamp) VALUES (?,?,?,?,?)",
        (msg_id, "me", body.receiver_id, body.text, now)
    )
    db.commit()
    db.close()
    payload = {
        "type": "message",
        "id": msg_id,
        "sender_id": "me",
        "receiver_id": body.receiver_id,
        "text": body.text,
        "timestamp": now,
        "read": 0,
    }
    await manager.send_to(body.receiver_id, payload)
    return payload

# ─── WebSocket ────────────────────────────────────────────────────────────────

REPLIES = [
    "Got it! 👍","Sure thing!","That's interesting 🤔","Haha 😂 totally!",
    "Okay sounds good!","Let me check on that","Will do!","That's great news! 🎉",
    "Makes sense!","Noted. Thanks!","Absolutely!","Can you share more details?",
    "On it! 💪","👏 Nice one!","Catch you later!","Sounds fun! 🎉",
    "I'll get back to you on that","Perfect timing!","Interesting...","Tell me more!",
]

import random

@app.websocket("/ws/{user_id}")
async def websocket_endpoint(ws: WebSocket, user_id: str):
    await manager.connect(user_id, ws)
    await manager.broadcast({"type": "presence", "user_id": user_id, "online": True})
    try:
        while True:
            raw = await ws.receive_text()
            data = json.loads(raw)

            if data["type"] == "message":
                msg_id = str(uuid.uuid4())
                now = datetime.now().strftime("%I:%M %p").lstrip("0")
                receiver_id = data["receiver_id"]
                text = data["text"]

                db = get_db()
                db.execute(
                    "INSERT INTO messages (id,sender_id,receiver_id,text,timestamp) VALUES (?,?,?,?,?)",
                    (msg_id, user_id, receiver_id, text, now)
                )
                db.commit()
                db.close()

                payload = {
                    "type": "message",
                    "id": msg_id,
                    "sender_id": user_id,
                    "receiver_id": receiver_id,
                    "text": text,
                    "timestamp": now,
                    "read": 0,
                }
                # Echo to sender
                await manager.send_to(user_id, payload)
                # Deliver to receiver if online
                await manager.send_to(receiver_id, payload)

                # Simulate auto-reply after delay
                async def auto_reply(rid, sid, delay):
                    await asyncio.sleep(delay)
                    reply_text = random.choice(REPLIES)
                    r_id = str(uuid.uuid4())
                    r_now = datetime.now().strftime("%I:%M %p").lstrip("0")
                    db2 = get_db()
                    db2.execute(
                        "INSERT INTO messages (id,sender_id,receiver_id,text,timestamp) VALUES (?,?,?,?,?)",
                        (r_id, rid, sid, reply_text, r_now)
                    )
                    db2.commit()
                    db2.close()
                    r_payload = {
                        "type": "message",
                        "id": r_id,
                        "sender_id": rid,
                        "receiver_id": sid,
                        "text": reply_text,
                        "timestamp": r_now,
                        "read": 0,
                    }
                    await manager.send_to(sid, r_payload)
                    # Also send typing_stop before reply
                    await manager.send_to(sid, {"type": "typing", "user_id": rid, "typing": False})

                # Send typing indicator
                async def typing_sequence(rid, sid):
                    await asyncio.sleep(0.8)
                    await manager.send_to(sid, {"type": "typing", "user_id": rid, "typing": True})
                    delay = 1.5 + random.random() * 1.5
                    await auto_reply(rid, sid, delay)

                asyncio.create_task(typing_sequence(receiver_id, user_id))

            elif data["type"] == "typing":
                await manager.send_to(data["receiver_id"], {
                    "type": "typing",
                    "user_id": user_id,
                    "typing": data["typing"],
                })

            elif data["type"] == "read":
                db = get_db()
                db.execute(
                    "UPDATE messages SET read=1 WHERE sender_id=? AND receiver_id=? AND read=0",
                    (data["contact_id"], user_id)
                )
                db.commit()
                db.close()
                await manager.send_to(data["contact_id"], {
                    "type": "read",
                    "reader_id": user_id,
                })

    except WebSocketDisconnect:
        manager.disconnect(user_id)
        await manager.broadcast({"type": "presence", "user_id": user_id, "online": False})
