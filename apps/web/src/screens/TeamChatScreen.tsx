import { useCallback, useEffect, useRef, useState } from 'react';
import { useHeader } from '../state/chromeStore';
import { getTeamChat, reactTeamChat, readTeamChat, sendTeamChat, TEAM_REACTIONS, type TeamChannel, type TeamMessage, type TeamReaction } from '../api/endpoints';
import { useTeamChatStore } from '../state/teamChatStore';
import { useRates } from '../state/dataSaver';

/**
 * Team chat (Ops v99, §17): one conversation for the office and the field.
 *
 * Drivers, technicians and the office's Admins and managers, together: to
 * say you can't work today, ask for an order to be moved, or check
 * something about a customer — kept here, beside the orders, instead of in
 * private messages the office never sees. New messages arrive every few
 * seconds while this screen is open; a phone with notifications on hears
 * them when it is closed.
 */
const ROLE_WORD: Record<string, string> = { driver: 'Driver', technician: 'Technician', management: 'Office (Driver App)', coordinator: 'Warehouse coordinator', workshop: 'Workshop' };
const tagOf = (m: TeamMessage) => (m.author.app === 'driver-app' ? ROLE_WORD[m.author.role ?? ''] ?? 'Driver App' : `Office${m.author.branch ? ` · ${m.author.branch}` : ''}`);
const time = (iso: string) => new Date(iso).toLocaleString('en-ZA', { timeZone: 'Africa/Johannesburg', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
/* The most a message can hold (the server's own limit), measured as the server measures it. */
const CHAT_MAX = 2000;
const overBy = (t: string) => t.replace(/\r\n?/g, '\n').trim().length - CHAT_MAX;
/* The three things the field most often needs to say, one tap away. */
const QUICK = ["I can't work today — please move my orders.", 'Please reassign this order:', 'Customer not home — what should I do?'];

/* Ops v138 (the owner, 19 October): reactions, WhatsApp's way — the row of seven from the smile beside the time,
   one a person a message; under the message each emoji with how many; tapped, who, and for one's own, Take it off. */
function Reactions({ m, picking, onPick, onReact }: { m: TeamMessage; picking: boolean; onPick: (on: boolean) => void; onReact: (e: TeamReaction['emoji']) => void }) {
  const [who, setWho] = useState<string | null>(null);
  const lines = m.reactions ?? [];
  if (!lines.length && !picking) return null;
  const shown = lines.find((l) => l.emoji === who);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: m.mine ? 'flex-end' : 'flex-start', gap: 4, marginTop: 4 }}>
      {picking && (
        <div role="group" aria-label="React" data-testid="chat-react-row" className="card"
          style={{ display: 'flex', gap: 2, borderRadius: 999, padding: '3px 6px', boxShadow: '0 4px 14px rgba(13,33,55,0.12)' }}>
          {TEAM_REACTIONS.map((e) => {
            const mine = lines.some((l) => l.mine && l.emoji === e);
            return (
              <button key={e} type="button" data-testid="chat-react-pick" aria-label={`React ${e}`} aria-pressed={mine}
                onClick={() => { onReact(e); onPick(false); }}
                style={{ background: mine ? 'var(--pf-aqua-l, #E3F4F6)' : 'transparent', border: 0, borderRadius: 999, fontSize: 22, lineHeight: 1, padding: '6px 6px', minWidth: 36, minHeight: 36 }}>{e}</button>
            );
          })}
        </div>
      )}
      {lines.length > 0 && (
        <div data-testid="chat-reactions" style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
          {lines.map((l) => (
            <button key={l.emoji} type="button" data-testid="chat-reaction" aria-label={`${l.emoji} ${l.count}: ${l.names.join(', ')}`}
              aria-expanded={who === l.emoji} onClick={() => setWho(who === l.emoji ? null : l.emoji)}
              style={{ padding: '2px 9px', fontSize: 14, minHeight: 28, borderRadius: 999, background: 'var(--pf-surface, #FFFFFF)',
                border: `1px solid ${l.mine ? 'var(--pf-teal, #0B7A86)' : 'rgba(13,33,55,0.15)'}`, color: 'inherit', textTransform: 'none', letterSpacing: 0 }}>
              {l.emoji}{l.count > 1 ? ` ${l.count}` : ''}
            </button>
          ))}
        </div>
      )}
      {shown && (
        <div data-testid="chat-reaction-who" className="muted-text" style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span>{shown.emoji} {shown.names.join(', ')}</span>
          {shown.mine && <button type="button" className="btn btn-ghost" data-testid="chat-reaction-off" style={{ minHeight: 28, padding: '2px 8px' }}
            onClick={() => { onReact(shown.emoji); setWho(null); }}>Take it off</button>}
        </div>
      )}
    </div>
  );
}

export function TeamChatScreen() {
  useHeader('Team chat', 'Drivers, technicians & the office');
  const [messages, setMessages] = useState<TeamMessage[]>([]);
  const [text, setText] = useState('');
  const [orderRef, setOrderRef] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  /* v113 (CHAT-01): who a message is for — All, or this person's branch.
     The office server decides which branches are theirs. */
  const [channel, setChannel] = useState('field');
  const [channels, setChannels] = useState<TeamChannel[]>([]);
  const setUnread = useTeamChatStore((s) => s.setUnread);
  const end = useRef<HTMLDivElement | null>(null);
  /* Ops v138: where to ask for changed reactions from (the office's clock), and whose row is open. */
  const rxAt = useRef<string | null>(null);
  const [picking, setPicking] = useState<number | null>(null);
  const every = useRates().chat;
  const last = messages.length ? messages[messages.length - 1].id : 0;

  const markRead = useCallback(async (upTo: number) => {
    if (!upTo) return;
    try {
      const r = await readTeamChat(upTo, channel);
      setUnread(r.unread);
      if (r.byChannel) setChannels((cs) => cs.map((c) => ({ ...c, unread: r.byChannel![c.id] ?? 0 })));
    } catch { /* the next look marks it */ }
  }, [setUnread, channel]);

  useEffect(() => {
    let alive = true;
    setLoaded(false);
    getTeamChat({ channel }).then((r) => {
      if (!alive) return;
      setMessages(r.messages); setLoaded(true); setError('');
      if (r.channels) setChannels(r.channels);
      rxAt.current = r.rxAt ?? null;
      void markRead(r.messages.length ? r.messages[r.messages.length - 1].id : 0);
    }).catch((e) => { if (alive) { setError(e instanceof Error ? e.message : 'Could not load the chat.'); setLoaded(true); } });
    return () => { alive = false; };
  }, [markRead, channel]);

  /* Anything newer, every five seconds while the screen is open and visible
     (every fifteen with Data saver on). */
  useEffect(() => {
    const tick = async () => {
      if (document.hidden || !loaded) return;
      try {
        const r = await getTeamChat({ after: last, channel, rx: rxAt.current });
        if (r.channels) setChannels(r.channels);
        if (r.rxAt) rxAt.current = r.rxAt;
        if (r.reactions?.length) {
          const by = new Map(r.reactions.map((x) => [x.id, x.reactions]));
          setMessages((prev) => prev.map((m) => (by.has(m.id) ? { ...m, reactions: by.get(m.id) } : m)));
        }
        if (r.messages.length) {
          setMessages((prev) => [...prev, ...r.messages.filter((m) => !prev.some((p) => p.id === m.id))]);
          void markRead(r.messages[r.messages.length - 1].id);
        }
        setError('');
      } catch { /* a dead spot: the next tick tries again */ }
    };
    const t = window.setInterval(tick, every);
    return () => window.clearInterval(t);
  }, [last, loaded, markRead, every, channel]);

  useEffect(() => { end.current?.scrollIntoView?.({ block: 'end' }); }, [messages.length]);

  const react = async (m: TeamMessage, emoji: TeamReaction['emoji']) => {
    const mine = (m.reactions ?? []).find((l) => l.mine)?.emoji ?? null;
    try {
      const r = await reactTeamChat(m.id, mine === emoji ? null : emoji, channel);
      setMessages((prev) => prev.map((x) => (x.id === m.id ? { ...x, reactions: r.reactions } : x)));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Not saved. Try again.');
    }
  };

  const send = async () => {
    const body = text.trim();
    if (!body || busy || overBy(text) > 0) return;
    setBusy(true); setError('');
    try {
      const r = await sendTeamChat(body, orderRef.trim() || null, channel);
      setMessages((prev) => [...prev, r.message]);
      setText(''); setOrderRef('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Not sent. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="screen stack chat-screen" data-testid="team-chat">
      {/* v113 (CHAT-01): who the message is for. A branch's conversation is
          that branch's — its office, drivers and technicians, and management. */}
      {channels.length > 1 && (
        <div className="seg seg--full" role="tablist" aria-label="Who is this for" data-testid="chat-audience">
          {channels.map((c) => (
            <button key={c.id} role="tab" aria-selected={channel === c.id} className={`seg-btn ${channel === c.id ? 'active' : ''}`}
              data-testid={`chat-to-${c.id === 'field' ? 'all' : c.name.toLowerCase()}`} onClick={() => { setMessages([]); setChannel(c.id); }}>
              {c.id === 'field' ? 'All' : c.name}{c.unread > 0 && channel !== c.id ? <span className="seg-count">{c.unread}</span> : null}
            </button>
          ))}
        </div>
      )}
      <div className="muted-text" data-testid="chat-audience-words">
        {channel === 'field'
          ? "Everyone at Puriflow sees this: the office, drivers and technicians at every branch. Say when you can't work, ask for an order to be moved, or check something about a customer — here, not on WhatsApp, so it stays with the orders."
          : `Only ${channel.slice(6)} sees this: its office, its drivers and technicians, and management.`}
      </div>
      {error && <div className="card" role="alert" style={{ borderLeft: '3px solid var(--pf-red-ink)', padding: '10px 12px', font: '500 13px Inter' }}>{error}</div>}
      <div className="chat-list" aria-live="polite">
        {loaded && !messages.length && !error && <div className="muted-text">No messages yet. Say hello to the team.</div>}
        {messages.map((m) => (
          <div key={m.id} className={m.mine ? 'chat-msg chat-msg--mine' : 'chat-msg'} data-testid="chat-msg">
            {!m.mine && <div className="chat-msg__who"><strong>{m.author.name}</strong> · {tagOf(m)}</div>}
            <div className="chat-msg__body">{m.removed ? <em>Message removed</em> : m.body}</div>
            {!m.removed && <Reactions m={m} picking={picking === m.id} onPick={(on) => setPicking(on ? m.id : null)} onReact={(e) => void react(m, e)} />}
            <div className="chat-msg__meta" style={{ display: 'flex', gap: 8, alignItems: 'center', justifyContent: m.mine ? 'flex-end' : 'flex-start' }}>
              <span>{m.orderRef ? `${m.orderRef} · ` : ''}{time(m.at)}</span>
              {!m.removed && <button type="button" data-testid="chat-react" aria-label="React" aria-expanded={picking === m.id}
                onClick={() => setPicking(picking === m.id ? null : m.id)}
                style={{ background: 'transparent', border: 0, padding: '2px 4px', fontSize: 15, lineHeight: 1, opacity: 0.7, minWidth: 28, minHeight: 28 }}>☺</button>}
            </div>
          </div>
        ))}
        <div ref={end} />
      </div>
      <div className="chat-quick">
        {QUICK.map((q) => (
          <button key={q} type="button" className="chip" onClick={() => setText((t) => (t ? `${t} ${q}` : q))}>{q}</button>
        ))}
      </div>
      <div className="chat-composer">
        {/* CHK-001 (C1-P34): never cut short without a word — the box takes all of it and says how much too long it is. */}
        <textarea className="textarea" rows={2} value={text} aria-invalid={overBy(text) > 0 || undefined} placeholder={channel === 'field' ? 'Message everyone…' : `Message ${channel.slice(6)}…`} aria-label="Message"
          data-testid="chat-input" onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); } }} />
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <input className="input" style={{ maxWidth: 190 }} value={orderRef} placeholder="Order no. (optional)" aria-label="Order number"
            onChange={(e) => setOrderRef(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''))} />
          <button className="btn btn-primary" data-testid="chat-send" disabled={busy || !text.trim() || overBy(text) > 0} onClick={() => void send()}>
            {busy ? 'Sending…' : 'Send'}
          </button>
        </div>
        {overBy(text) > 0 && <div role="status" data-testid="chat-too-long" style={{ color: 'var(--pf-red-ink)', font: '600 12.5px Inter' }}>
          Too long by {overBy(text).toLocaleString('en-ZA')} character{overBy(text) === 1 ? '' : 's'} — shorten it or send it in two.</div>}
      </div>
    </div>
  );
}
