// Small pieces that several pages share.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { encode } from 'uqr';
import { Icon } from './Icon';
import { useWater } from './Stage';
import { clock, type GameState, type Guess, type Player, type Room } from './room';
import { getLanguage, t } from './i18n';

export const LETTERS = ['A', 'B', 'C', 'D'];

export const number = (n: number) => n.toLocaleString(getLanguage() === 'ar' ? 'ar-EG' : 'en');

export function ordinal(n: number) {
  if (getLanguage() === 'ar') return `المركز ${number(n)}`;
  const suffix = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th';
  return `${n}${suffix}`;
}

/** "Sara", "Sara and Omar", "Sara, Omar and Lily", "Sara, Omar and 5 more". */
export function listed(names: string[], most = 3) {
  if (names.length <= 1) return names[0] ?? '';
  const shown = names.length > most ? names.slice(0, most - 1) : names.slice(0, -1);
  const last = names.length > most ? `${names.length - shown.length} more` : names.at(-1);
  return getLanguage() === 'ar' ? `${shown.join('، ')} و${last}` : `${shown.join(', ')} and ${last}`;
}

/** Highest first. People on the same score share a place. */
export function ranked(players: Player[], scoreOf = (p: Player) => p.score) {
  const order = players.filter((p) => p.playing && (p.online || p.score > 0))
    .map((player) => ({ player, score: scoreOf(player) }))
    .sort((a, b) => b.score - a.score || a.player.name.localeCompare(b.player.name));
  return order.map((row) => ({ ...row, place: order.findIndex((o) => o.score === row.score) + 1 }));
}

/** True once `ms` have passed since the page appeared. */
export function useAfter(ms: number) {
  const [passed, setPassed] = useState(ms <= 0);
  useEffect(() => {
    const timer = setTimeout(() => setPassed(true), ms);
    return () => clearTimeout(timer);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return passed;
}

/** True once the shared clock reaches `time`. */
export const useReached = (time: number) => useAfter(Math.max(0, time - clock.now()));

export function useViewport() {
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight });
  useEffect(() => {
    const update = () => setSize({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  return size;
}

/** Where an element sits on its page and how tall it is, kept up to date. */
export interface Spot { top: number; height: number }
export function useSpot() {
  const ref = useRef<HTMLDivElement>(null);
  const [spot, setSpot] = useState<Spot>({ top: 0, height: 0 });
  useLayoutEffect(() => {
    const el = ref.current!;
    const measure = () => {
      const { offsetTop: top, offsetHeight: height } = el;
      setSpot((old) => (old.top === top && old.height === height ? old : { top, height }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, spot] as const;
}

/** The space either side of a page. Matches --pad in the styles. */
export const margin = (w: number) => Math.min(Math.max(20, w * 0.05), 76);

/** A phone on its side. */
export const isSideways = ({ w, h }: { w: number; h: number }) => h <= 500 && w >= h;
/** Room for things side by side. Matches the wide layout in the styles. */
export const isWide = ({ w, h }: { w: number; h: number }) => w >= h && (w >= 820 || h <= 500);

/**
 * A type size that lets `text` fill `share` of the screen's height without spilling over or
 * splitting a word. `widest` and `tallest` are the most it can be, as shares of the screen.
 */
export function fitted(text: string, { w, h }: { w: number; h: number }, share: number, widest = 0.1, tallest = 0.115) {
  const line = Math.min(w * 0.9, w - 40);
  const longest = Math.max(...text.split(/\s+/).map((word) => word.length));
  const single = line / (text.length * 0.62);
  if (single >= w * 0.1) return Math.min(single, w * widest, h * tallest);
  const size = Math.sqrt((line * h * share) / (text.length * 0.78));
  return Math.min(Math.max(26, Math.min(size, w * widest, h * tallest)), line / (longest * 0.64));
}

export function Bar({ left, right }: { left: ReactNode; right?: ReactNode }) {
  return <header className="bar"><div>{left}</div><div>{right}</div></header>;
}

/** Who picked something, fastest first. */
export function Who({ picks, players, me }: { picks: Guess[]; players: Player[]; me: string }) {
  return (
    <ul className="who" data-lively={picks.length <= 12 || undefined}>
      {picks.map((pick) => {
        const player = players.find((p) => p.id === pick.player);
        return player && (
          <li key={pick.player} data-me={player.id === me || undefined}>
            <Icon name={player.creature} />
            <bdi>{player.name}</bdi>
          </li>
        );
      })}
    </ul>
  );
}

/** The host by name, unless the host is a big screen that isn't playing. */
export function HostName({ state }: { state: GameState }) {
  const host = state.players.find((p) => p.id === state.hostId);
  return host?.playing ? <bdi>{host.name}</bdi> : <>{t('the host')}</>;
}

/** The water at the bottom of the screen: the host's next step, or who everyone is waiting for. */
export function HostDock({ room, state, action, onGo }: {
  room: Room; state: GameState; action: string; onGo: () => Promise<unknown>;
}) {
  const water = useWater();
  const [busy, setBusy] = useState(false);
  if (state.hostId === room.me) {
    return (
      <button className="dock-action" disabled={busy}
        onClick={(e) => {
          setBusy(true);
          water.splash(e.clientX || window.innerWidth / 2, 2.4, 8);
          void onGo().finally(() => setTimeout(() => setBusy(false), 1200));
        }}>
        {action}
      </button>
    );
  }
  return <p className="dock-note">{state.settings.auto && state.phase !== 'finished' ? t('Moving on in a moment') : <>{t('Waiting for')} <HostName state={state} /></>}</p>;
}

export function Qr({ text }: { text: string }) {
  const { size, path } = useMemo(() => {
    const { data, size } = encode(text, { ecc: 'M', border: 0 });
    let path = '';
    data.forEach((row, y) => {
      for (let x = 0; x < size; x++) {
        const from = x;
        while (x < size && row[x]) x++;
        if (x > from) path += `M${from} ${y}h${x - from}v1h${from - x}z`;
      }
    });
    return { size, path };
  }, [text]);
  return (
    <svg className="qr" viewBox={`0 0 ${size} ${size}`} fill="currentColor" shapeRendering="crispEdges" role="img" aria-label={t('QR code to join this game')}>
      <path d={path} />
    </svg>
  );
}
