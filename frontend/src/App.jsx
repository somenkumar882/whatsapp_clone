import { useState, useEffect, useRef, useCallback } from "react";

const API = "http://localhost:8000";
const WS_URL = "ws://localhost:8000/ws/me";
const MY_ID = "me";

const EMOJIS = ["😀","😂","😍","🥰","😎","🤔","👍","❤️","🔥","✨","🎉","🙏","😭","😅","🤣","💯","🚀","💪","🌟","😊","🥳","👏","💬","😮","🤩","😏","😇","🌹","💎","🎯"];

export default function App() {
  const [contacts, setContacts]     = useState([]);
  const [activeId, setActiveId]     = useState(null);
  const [messages, setMessages]     = useState({});   // { contactId: [...] }
  const [unread, setUnread]         = useState({});   // { contactId: count }
  const [typing, setTyping]         = useState({});   // { contactId: bool }
  const [online, setOnline]         = useState({});   // { contactId: bool }
  const [input, setInput]           = useState("");
  const [search, setSearch]         = useState("");
  const [emojiOpen, setEmojiOpen]   = useState(false);
  const [wsReady, setWsReady]       = useState(false);

  const wsRef       = useRef(null);
  const msgEnd      = useRef(null);
  const inputRef    = useRef(null);
  const typingTimer = useRef(null);

  // ── Load contacts & unread counts ──────────────────────────────────────────
  useEffect(() => {
    fetch(`${API}/users`)
      .then(r => r.json())
      .then(users => {
        setContacts(users);
        const onlineMap = {};
        users.forEach(u => { onlineMap[u.id] = u.online === 1; });
        setOnline(onlineMap);
      });
    fetch(`${API}/unread-counts`)
      .then(r => r.json())
      .then(setUnread);
  }, []);

  // ── WebSocket connection ───────────────────────────────────────────────────
  useEffect(() => {
    const ws = new WebSocket(WS_URL);
    wsRef.current = ws;

    ws.onopen  = () => setWsReady(true);
    ws.onclose = () => setWsReady(false);

    ws.onmessage = (e) => {
      const data = JSON.parse(e.data);

      if (data.type === "message") {
        const contactId = data.sender_id === MY_ID ? data.receiver_id : data.sender_id;
        setMessages(prev => ({
          ...prev,
          [contactId]: [...(prev[contactId] || []), data],
        }));
        // Increment unread if not active chat
        if (data.sender_id !== MY_ID) {
          setActiveId(cur => {
            if (cur !== contactId) {
              setUnread(u => ({ ...u, [contactId]: (u[contactId] || 0) + 1 }));
            }
            return cur;
          });
        }
      }

      if (data.type === "typing") {
        setTyping(prev => ({ ...prev, [data.user_id]: data.typing }));
      }

      if (data.type === "presence") {
        setOnline(prev => ({ ...prev, [data.user_id]: data.online }));
      }

      if (data.type === "read") {
        // Messages we sent have been read — update UI tick
      }
    };

    return () => ws.close();
  }, []);

  // ── Auto-scroll ────────────────────────────────────────────────────────────
  useEffect(() => {
    msgEnd.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, activeId, typing]);

  // ── Open chat ──────────────────────────────────────────────────────────────
  const openChat = useCallback(async (contactId) => {
    setActiveId(contactId);
    setEmojiOpen(false);
    // Load messages if not cached
    if (!messages[contactId]) {
      const msgs = await fetch(`${API}/messages/${contactId}`).then(r => r.json());
      setMessages(prev => ({ ...prev, [contactId]: msgs }));
    }
    // Mark read
    setUnread(u => ({ ...u, [contactId]: 0 }));
    wsRef.current?.send(JSON.stringify({ type: "read", contact_id: contactId }));
    setTimeout(() => inputRef.current?.focus(), 100);
  }, [messages]);

  // ── Send message ───────────────────────────────────────────────────────────
  const sendMessage = useCallback(() => {
    const text = input.trim();
    if (!text || !activeId) return;
    setInput("");
    if (wsReady && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: "message", receiver_id: activeId, text }));
    } else {
      // REST fallback
      fetch(`${API}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ receiver_id: activeId, text }),
      }).then(r => r.json()).then(msg => {
        setMessages(prev => ({ ...prev, [activeId]: [...(prev[activeId] || []), msg] }));
      });
    }
    clearTimeout(typingTimer.current);
    wsRef.current?.send(JSON.stringify({ type: "typing", receiver_id: activeId, typing: false }));
  }, [input, activeId, wsReady]);

  const handleKey = (e) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendMessage(); }
  };

  const handleInputChange = (e) => {
    setInput(e.target.value);
    if (!activeId) return;
    wsRef.current?.send(JSON.stringify({ type: "typing", receiver_id: activeId, typing: true }));
    clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(() => {
      wsRef.current?.send(JSON.stringify({ type: "typing", receiver_id: activeId, typing: false }));
    }, 2000);
  };

  // ── Derived data ───────────────────────────────────────────────────────────
  const activeContact = contacts.find(c => c.id === activeId);
  const activeMessages = (activeId && messages[activeId]) || [];
  const filteredContacts = contacts.filter(c =>
    c.name.toLowerCase().includes(search.toLowerCase())
  );

  const lastMsg = (id) => {
    const msgs = messages[id];
    if (!msgs || !msgs.length) return "";
    return msgs[msgs.length - 1].text;
  };
  const lastTime = (id) => {
    const msgs = messages[id];
    if (!msgs || !msgs.length) return "";
    return msgs[msgs.length - 1].timestamp;
  };

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <div style={S.app}>
      {/* SIDEBAR */}
      <div style={S.sidebar}>
        <div style={S.sidebarHeader}>
          <div style={{ ...S.avatar, background: "#00a884" }}>P</div>
          <div style={S.headerIcons}>
            <button style={S.iconBtn} title="New chat">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="10" y1="10" x2="14" y2="10"/></svg>
            </button>
            <button style={S.iconBtn} title="Menu">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/></svg>
            </button>
          </div>
        </div>

        <div style={S.searchBox}>
          <div style={{ position: "relative" }}>
            <span style={S.searchIcon}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
            </span>
            <input style={S.searchInput} placeholder="Search or start new chat"
              value={search} onChange={e => setSearch(e.target.value)} />
          </div>
        </div>

        <div style={S.contactList}>
          {filteredContacts.map(c => (
            <div key={c.id} style={{ ...S.contactItem, ...(activeId === c.id ? S.contactActive : {}) }}
              onClick={() => openChat(c.id)}>
              <div style={{ position: "relative" }}>
                <div style={{ ...S.cAvatar, background: c.color }}>{c.avatar}</div>
                {online[c.id] && <div style={S.onlineDot} />}
              </div>
              <div style={S.cInfo}>
                <div style={S.cNameRow}>
                  <span style={S.cName}>{c.name}</span>
                  <span style={S.cTime}>{lastTime(c.id)}</span>
                </div>
                <div style={S.cMsgRow}>
                  <span style={S.cPreview}>{typing[c.id] ? "typing..." : lastMsg(c.id) || c.status}</span>
                  {(unread[c.id] > 0) && <span style={S.badge}>{unread[c.id]}</span>}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* CHAT AREA */}
      <div style={S.chatArea}>
        {!activeId ? (
          <div style={S.emptyState}>
            <div style={S.waLogo}>💬</div>
            <p style={{ fontSize: 20, color: "#e9edef", fontWeight: 300 }}>WhatsApp Web</p>
            <p style={{ fontSize: 14, color: "#8696a0", textAlign: "center", maxWidth: 300 }}>
              Send and receive messages without keeping your phone online.
            </p>
            <div style={{ fontSize: 12, color: wsReady ? "#00a884" : "#f59e0b", marginTop: 8 }}>
              {wsReady ? "🟢 Connected to server" : "🟡 Connecting..."}
            </div>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
            {/* Chat header */}
            <div style={S.chatHeader}>
              <div style={{ ...S.hAvatar, background: activeContact?.color }}>{activeContact?.avatar}</div>
              <div style={{ flex: 1 }}>
                <div style={S.hName}>{activeContact?.name}</div>
                <div style={S.hStatus}>
                  {typing[activeId] ? <span style={{ color: "#00a884" }}>typing...</span>
                    : online[activeId] ? "online" : activeContact?.status}
                </div>
              </div>
              <div style={S.headerIcons}>
                {[
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2" ry="2"/></svg>,
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.69 12 19.79 19.79 0 0 1 1.61 3.18 2 2 0 0 1 3.6 1h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L7.91 8.66a16 16 0 0 0 6 6l.92-.92a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 21.44 14.93z"/></svg>,
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>,
                ].map((icon, i) => (
                  <button key={i} style={S.iconBtn}>{icon}</button>
                ))}
              </div>
            </div>

            {/* Messages */}
            <div style={S.messages}>
              {activeMessages.map((m, i) => {
                const isMine = m.sender_id === MY_ID;
                return (
                  <div key={m.id || i} style={{ ...S.bubbleWrap, alignSelf: isMine ? "flex-end" : "flex-start" }}>
                    <div style={{ ...S.bubble, ...(isMine ? S.bubbleSent : S.bubbleRecv) }}>
                      <span style={S.msgText}>{m.text}</span>
                      <div style={S.msgMeta}>
                        <span style={S.msgTime}>{m.timestamp}</span>
                        {isMine && <span style={{ fontSize: 13, color: "#53bdeb" }}>✓✓</span>}
                      </div>
                    </div>
                  </div>
                );
              })}
              {typing[activeId] && (
                <div style={S.typingBubble}>
                  {[0,1,2].map(i => <div key={i} style={{ ...S.typingDot, animationDelay: `${i*0.2}s` }} />)}
                </div>
              )}
              <div ref={msgEnd} />
            </div>

            {/* Input bar */}
            <div style={S.inputBar}>
              <button style={S.emojiBtn} onClick={() => setEmojiOpen(o => !o)}>😊</button>
              <textarea ref={inputRef} style={S.msgInput} rows={1}
                placeholder="Type a message"
                value={input}
                onChange={handleInputChange}
                onKeyDown={handleKey} />
              <button style={S.sendBtn} onClick={sendMessage}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>
              </button>
              {emojiOpen && (
                <div style={S.emojiPicker}>
                  {EMOJIS.map(e => (
                    <span key={e} style={S.emojiItem}
                      onClick={() => { setInput(i => i + e); setEmojiOpen(false); inputRef.current?.focus(); }}>
                      {e}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────
const S = {
  app:            { display:"flex", height:"100vh", background:"#111b21", color:"#e9edef", fontFamily:"'Segoe UI',sans-serif", overflow:"hidden" },
  sidebar:        { width:360, display:"flex", flexDirection:"column", borderRight:"1px solid #2a3942", background:"#111b21", flexShrink:0 },
  sidebarHeader:  { display:"flex", alignItems:"center", justifyContent:"space-between", padding:"10px 16px", background:"#202c33" },
  avatar:         { width:40, height:40, borderRadius:"50%", display:"flex", alignItems:"center", justifyContent:"center", fontWeight:600, fontSize:16, color:"#fff" },
  headerIcons:    { display:"flex", gap:4 },
  iconBtn:        { width:36, height:36, border:"none", background:"none", color:"#aebac1", cursor:"pointer", borderRadius:"50%", display:"flex", alignItems:"center", justifyContent:"center", transition:"background 0.15s" },
  searchBox:      { padding:"8px 12px", background:"#111b21" },
  searchIcon:     { position:"absolute", left:12, top:"50%", transform:"translateY(-50%)", color:"#8696a0" },
  searchInput:    { width:"100%", padding:"8px 14px 8px 40px", border:"none", borderRadius:8, background:"#202c33", color:"#e9edef", fontSize:14, outline:"none" },
  contactList:    { flex:1, overflowY:"auto" },
  contactItem:    { display:"flex", alignItems:"center", padding:"10px 16px", cursor:"pointer", gap:12, borderBottom:"0.5px solid #1f2c33", transition:"background 0.1s" },
  contactActive:  { background:"#2a3942" },
  cAvatar:        { width:49, height:49, borderRadius:"50%", display:"flex", alignItems:"center", justifyContent:"center", fontWeight:600, fontSize:18, color:"#fff", flexShrink:0 },
  onlineDot:      { position:"absolute", bottom:2, right:2, width:11, height:11, borderRadius:"50%", background:"#00a884", border:"2px solid #111b21" },
  cInfo:          { flex:1, minWidth:0 },
  cNameRow:       { display:"flex", justifyContent:"space-between", alignItems:"center" },
  cName:          { fontSize:17, fontWeight:400, color:"#e9edef", whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis" },
  cTime:          { fontSize:12, color:"#8696a0", whiteSpace:"nowrap" },
  cMsgRow:        { display:"flex", justifyContent:"space-between", alignItems:"center", marginTop:2 },
  cPreview:       { fontSize:14, color:"#8696a0", whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis", maxWidth:200 },
  badge:          { background:"#00a884", color:"#fff", fontSize:11, fontWeight:600, minWidth:20, height:20, borderRadius:10, display:"flex", alignItems:"center", justifyContent:"center", padding:"0 5px" },
  chatArea:       { flex:1, display:"flex", flexDirection:"column", background:"#0b141a", position:"relative" },
  emptyState:     { flex:1, display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center", gap:16 },
  waLogo:         { width:64, height:64, background:"#00a884", borderRadius:"50%", display:"flex", alignItems:"center", justifyContent:"center", fontSize:36 },
  chatHeader:     { display:"flex", alignItems:"center", padding:"10px 16px", background:"#202c33", gap:12, zIndex:10, position:"relative" },
  hAvatar:        { width:40, height:40, borderRadius:"50%", display:"flex", alignItems:"center", justifyContent:"center", fontWeight:600, fontSize:16, color:"#fff" },
  hName:          { fontSize:17, fontWeight:500, color:"#e9edef" },
  hStatus:        { fontSize:13, color:"#8696a0" },
  messages:       { flex:1, overflowY:"auto", padding:16, display:"flex", flexDirection:"column", gap:4, position:"relative", zIndex:1 },
  bubbleWrap:     { display:"flex", maxWidth:"65%" },
  bubble:         { padding:"6px 10px 8px", borderRadius:8, fontSize:14.5, lineHeight:1.5, wordBreak:"break-word" },
  bubbleSent:     { background:"#005c4b", borderRadius:"8px 0 8px 8px" },
  bubbleRecv:     { background:"#202c33", borderRadius:"0 8px 8px 8px" },
  msgText:        { color:"#e9edef" },
  msgMeta:        { display:"flex", alignItems:"center", justifyContent:"flex-end", gap:4, marginTop:2 },
  msgTime:        { fontSize:11, color:"#8696a0" },
  typingBubble:   { display:"flex", alignItems:"center", gap:4, padding:"10px 14px", background:"#202c33", borderRadius:"0 12px 12px 12px", alignSelf:"flex-start" },
  typingDot:      { width:8, height:8, borderRadius:"50%", background:"#8696a0", animation:"typingAnim 1.2s infinite" },
  inputBar:       { display:"flex", alignItems:"center", padding:"10px 16px", background:"#202c33", gap:10, position:"relative", zIndex:10 },
  emojiBtn:       { width:38, height:38, border:"none", background:"none", cursor:"pointer", fontSize:22, borderRadius:"50%", display:"flex", alignItems:"center", justifyContent:"center" },
  msgInput:       { flex:1, padding:"10px 16px", border:"none", borderRadius:10, background:"#2a3942", color:"#e9edef", fontSize:15, outline:"none", resize:"none", maxHeight:120, fontFamily:"inherit" },
  sendBtn:        { width:42, height:42, border:"none", background:"#00a884", cursor:"pointer", borderRadius:"50%", display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 },
  emojiBtn2:      { width:38, height:38, border:"none", background:"none", color:"#8696a0", cursor:"pointer", fontSize:20, borderRadius:"50%", display:"flex", alignItems:"center", justifyContent:"center" },
  emojiPicker:    { position:"absolute", bottom:70, left:16, background:"#233138", borderRadius:12, padding:12, display:"flex", flexWrap:"wrap", gap:6, width:280, zIndex:100, boxShadow:"0 4px 20px rgba(0,0,0,0.4)" },
  emojiItem:      { fontSize:24, cursor:"pointer", padding:4, borderRadius:6 },
};
