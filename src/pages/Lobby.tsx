import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Icon } from '../Icon';
import { Bar, HostName, isWide, listed, margin, Qr, useSpot, useViewport, type Spot } from '../parts';
import { Page, useWater } from '../Stage';
import type { GameState, Player, Room } from '../room';
import { topicOf } from '../topics';
import { t } from '../i18n';

export function Lobby({ room, state, link, onSetup, onLeave }: {
  room: Room; state: GameState; link: string; onSetup: () => void; onLeave: () => void;
}) {
  const water = useWater();
  const [starting, setStarting] = useState(false);
  const hosting = state.hostId === room.me;
  const playing = state.players.filter((p) => p.playing);
  const { count, seconds, categories } = state.settings;
  const { w, h } = useViewport();
  const [open, space] = useSpot();
  const shoal = fit(playing.length, w * 0.92, h, space);

  const start = (x: number) => {
    setStarting(true);
    water.splash(x, 3, 12);
    void room.start().finally(() => setTimeout(() => setStarting(false), 1500));
  };

  return (
    <Page tide={{ share: 1 - shoal.surface / h }} className="lobby">
      <Bar left={<button className="link" onClick={onLeave}>{t('Leave')}</button>}
        right={hosting && <button className="link" onClick={onSetup}>{t('Game setup')}</button>} />
      <section className="invite">
        <BigCode code={state.code} />
        <div>
          <p>{t('Scan, or join at')} <b>{link.replace(/^https?:\/\//, '').replace(/\/\w+$/, '')}</b></p>
          <Share link={link} />
        </div>
        <Qr text={link} />
      </section>
      <div className="open-water" ref={open} />
      <Shoal players={playing} me={room.me} fit={shoal} />
      <footer className="lobby-foot">
        <p>
          {playing.length === 0 ? t('Nobody’s here yet') : playing.length === 1 && playing[0].id === room.me ? t('Just you so far') : `${playing.length} ${t('in the water')}`}
          {hosting && <>. {count} {t('questions')}, {seconds} {t('seconds each')}{categories.length < 3 && `, ${t('categories')}: ${listed(categories.map((c) => t(topicOf(c).name)))}`}</>}
        </p>
        {hosting
          ? <button className="solid" disabled={starting || playing.length === 0} onClick={(e) => start(e.clientX || window.innerWidth / 2)}>{t('Start the game')}</button>
          : <p className="waiting"><span>{t('Waiting for')} <HostName state={state} /></span></p>}
      </footer>
    </Page>
  );
}

/** The code, as large as it will go. */
function BigCode({ code }: { code: string }) {
  const { w, h } = useViewport();
  const width = useMemo(() => {
    const pen = document.createElement('canvas').getContext('2d')!;
    pen.font = '100px Chonburi';
    return pen.measureText(code).width / 100 - 0.08;
  }, [code]);
  const wide = isWide({ w, h });
  const size = Math.min((wide ? w * (w < 820 ? 0.43 : 0.5) : w - 2 * margin(w)) / width, h * (wide ? 0.33 : 0.19));
  return (
    <h1 className="code" style={{ '--size': `${size}px` } as CSSProperties} aria-label={`Game code ${code.split('').join(' ')}`}>{code}</h1>
  );
}

function Share({ link }: { link: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2200);
    return () => clearTimeout(timer);
  }, [copied]);
  const share = async () => {
    const phone = window.matchMedia('(pointer: coarse)').matches;
    if (phone && navigator.share) {
      await navigator.share({ title: 'Trivia Night', text: 'Come and play', url: link }).catch(() => { /* changed their mind */ });
      return;
    }
    setCopied(await copy(link));
  };
  return <button className="link" onClick={() => void share()}>{copied ? t('Link copied') : t('Share the link')}</button>;
}

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const box = document.createElement('textarea');
    box.value = text;
    document.body.append(box);
    box.select();
    const worked = document.execCommand('copy');
    box.remove();
    return worked;
  }
}

/** Everyone who's in, floating. The first row rides the surface and the rest swim below. */
function Shoal({ players, me, fit: { size, columns } }: { players: Player[]; me: string; fit: Fit }) {
  const { w } = useViewport();
  // People already here when the page opens are floating; anyone after that drops in.
  const early = useRef(new Set(players.filter((p) => p.id !== me).map((p) => p.id)));
  const spacing = Math.min((w * 0.92) / columns, size * 2.6);
  // In a crowd on a small screen there's only room for your own name, or none.
  const named = (p: Player) => size >= 44 || (p.id === me && size >= 28);
  const label = { fontSize: Math.min(Math.max(12, size * 0.19), 28), maxWidth: size >= 44 ? spacing - 6 : undefined };
  return (
    <ul className="shoal" aria-label={players.map((p) => p.name).join(', ')}>
      {players.map((p, i) => {
        const row = Math.floor(i / columns);
        const inRow = Math.min(columns, players.length - row * columns);
        const x = w / 2 + ((i % columns) - (inRow - 1) / 2) * spacing;
        const nudge = (p.id.charCodeAt(0) % 7) - 3;
        return (
          <li key={p.id} className="floater" data-id={p.id} data-size={size} data-drop={!early.current.has(p.id)}
            data-x={(x / w).toFixed(4)} data-depth={size * 0.08 + row * size * PITCH + (row ? nudge * 2 : 0)}
            data-away={!p.online || undefined} data-me={p.id === me || undefined} style={{ width: size }}>
            <Icon name={p.creature} />
            {named(p) && <bdi style={label}>{p.name}</bdi>}
          </li>
        );
      })}
    </ul>
  );
}

const PITCH = 1.5; // from one row to the next, in creatures

/** How big the creatures are, how many to a row, and how far down the screen the water starts. */
interface Fit { size: number; columns: number; surface: number }

/** The largest creatures that leave room for everyone between the invite and the button. */
function fit(players: number, across: number, h: number, { top, height }: Spot): Fit {
  const n = Math.max(1, players);
  const at = (size: number) => {
    const rows = Math.ceil(n / Math.max(1, Math.floor(across / (size * 1.45))));
    return { size, rows, columns: Math.ceil(n / rows), surface: Math.max(h * 0.49, top + 14 + size * 0.5) };
  };
  let size = Math.min(170, across * 0.29);
  let best = at(size);
  while (size > 15 && best.surface + size * (0.96 + PITCH * (best.rows - 1)) > top + height - 8) best = at(size *= 0.95);
  return best;
}
