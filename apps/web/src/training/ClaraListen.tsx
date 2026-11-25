import { useEffect, useRef, useState } from 'react';
import { CLARA_FACE, captionAt, minutesOf, recordingSrc, type ClaraRecording } from './voice';
import { useAppStore } from '../state/appStore';
import { shownTheme } from '../components/ThemeToggle';

/* ── Clara explains (v106) ───────────────────────────────────────────
   One player for the whole screen: pressing Play on one stops any other.
   The audio is fetched only when Play is pressed (preload none), and the
   caption follows her: the sentence she is saying, from the script she
   recorded. */
let current: HTMLAudioElement | null = null;

/* `face`: one face whatever the theme, where the ground is always dark (the welcome). */
export function ClaraAvatar({ size = 40, face }: { size?: number; face?: 'light' | 'dark' }) {
  const [gone, setGone] = useState(false);
  const themed = shownTheme(useAppStore((s) => s.theme));
  const shown = face ?? themed;
  if (gone) return null;
  return (
    <img src={CLARA_FACE[shown]} alt="" aria-hidden="true" width={size} height={size} draggable={false} onError={() => setGone(true)}
      data-face={shown}
      style={{ width: size, height: size, borderRadius: '50%', flexShrink: 0, display: 'block' }} />
  );
}

export function ClaraRecordingRow({ rec, forWho }: { rec: ClaraRecording; forWho?: string }) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [fraction, setFraction] = useState(0);
  const [failed, setFailed] = useState('');
  useEffect(() => () => { audio.current?.pause(); if (current === audio.current) current = null; }, []);
  const stop = () => { audio.current?.pause(); setPlaying(false); setLoading(false); };
  const play = () => {
    setFailed('');
    if (!audio.current) {
      const a = new Audio();
      a.preload = 'none';
      a.src = recordingSrc(rec.key);
      a.ontimeupdate = () => { if (a.duration) setFraction(a.currentTime / a.duration); };
      a.onplaying = () => { setLoading(false); setPlaying(true); };
      a.onwaiting = () => setLoading(true);
      a.onpause = () => setPlaying(false);
      a.onended = () => { setPlaying(false); setFraction(0); a.currentTime = 0; };
      a.onerror = () => { setPlaying(false); setLoading(false); setFailed('Clara could not be played just now. Check the signal and try again.'); };
      audio.current = a;
    }
    if (current && current !== audio.current) current.pause();
    current = audio.current;
    setLoading(true);
    audio.current.play().catch(() => { setLoading(false); setFailed('Clara could not be played just now. Check the signal and try again.'); });
  };
  const cap = playing || fraction > 0 ? captionAt(rec.text, fraction, rec.at) : null;
  return (
    <div className={`card clara-rec${playing ? ' clara-rec--on' : ''}`} data-testid="clara-recording" data-key={rec.key}>
      <div className="row" style={{ gap: 12, alignItems: 'center' }}>
        <ClaraAvatar size={40} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="training-title" style={{ fontSize: 15 }}>{rec.title}</div>
          <div className="muted-text">{forWho ? `${forWho} · ` : ''}{minutesOf(rec.seconds)}</div>
        </div>
        <button type="button" className={`btn ${playing ? 'btn-secondary' : 'btn-primary'}`} data-testid="clara-recording-play"
          aria-label={playing ? `Stop: ${rec.title}` : `Hear Clara: ${rec.title}`} onClick={() => (playing || loading ? stop() : play())}
          style={{ width: 'auto', flex: '0 0 auto', minWidth: 96, padding: '0 16px' }}>
          {playing ? 'Stop' : loading ? 'Loading…' : fraction > 0 ? 'Carry on' : 'Play'}
        </button>
      </div>
      {cap && (
        <div style={{ marginTop: 10 }}>
          <div className="clara-rec-bar" aria-hidden="true"><div style={{ width: `${Math.round(fraction * 100)}%` }} /></div>
          <div className="clara-rec-caption" aria-live="polite" data-testid="clara-recording-caption">{cap.text}</div>
        </div>
      )}
      {failed && <div className="muted-text" role="alert" style={{ marginTop: 8, color: 'var(--pf-red-ink)' }}>{failed}</div>}
    </div>
  );
}
