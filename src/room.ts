// The connection to one game. The database decides everything; this keeps a copy up to date.
import { createClient, type RealtimeChannel } from '@supabase/supabase-js';

export type Phase = 'lobby' | 'question' | 'reveal' | 'standings' | 'finished';

export interface Player {
  id: string;
  name: string;
  creature: string;
  playing: boolean;
  score: number;
  streak: number;
  online: boolean;
  answered: boolean;
}
export interface Guess { player: string; choice: number; points: number; ms: number }
export interface Round {
  turn: number;
  total: number;
  category: string;
  prompt: string;
  options: string[];
  opensAt: number;
  closesAt: number | null;
  // Only sent once the question is over:
  answer?: number;
  fact?: string;
  picks?: Guess[];
}
export interface Settings { count: number; seconds: number; auto: boolean; categories: string[] }
export interface GameState {
  code: string;
  version: number;
  now: number;
  phase: Phase;
  game: number;
  hostId: string;
  settings: Settings;
  round: Round | null;
  players: Player[];
}
export type PastRound = Required<Omit<Round, 'total' | 'opensAt' | 'closesAt'>>;

export interface Peek { code: string; phase: Phase; host: string | null; creatures: string[] }
interface Reply { state: GameState; choice: number | null }
interface Ticket { you: string; secret: string }

// With no Supabase project set, the site talks to whatever computer it was opened from.
const url = import.meta.env.VITE_SUPABASE_URL || location.origin;
const key = import.meta.env.VITE_SUPABASE_KEY || 'local';
const supabase = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});

const KNOWN = ['room_not_found', 'not_in_room', 'host_only', 'name_required', 'room_full', 'nobody_playing'] as const;
export type Problem = (typeof KNOWN)[number] | 'offline';

export class GameError extends Error {
  constructor(readonly problem: Problem) { super(problem); }
}
export const problemOf = (error: unknown): Problem => error instanceof GameError ? error.problem : 'offline';

async function call<T>(fn: string, args: object): Promise<T> {
  const { data, error } = await supabase.rpc(`trivia_${fn}`, args);
  if (error) throw new GameError(KNOWN.find((k) => k === error.message) ?? 'offline');
  return data as T;
}

export const peek = (code: string) => call<Peek | null>('peek', { p_code: code });


// Everyone's timer has to agree, so times are the database's, not the phone's. A reply can only
// arrive late, never early, so the largest gap seen is the closest to the truth.
const gaps: number[] = [];
let offset = 0;
export const clock = { now: () => Date.now() + offset };
function setClock(serverNow: number) {
  gaps.push(serverNow - Date.now());
  if (gaps.length > 12) gaps.shift();
  offset = Math.max(...gaps);
}


// Coming back after a reload or a closed tab. ----------------------------------------------

const store = {
  get<T>(name: string): T | null {
    try { return JSON.parse(localStorage.getItem(`trivia:${name}`) ?? 'null'); } catch { return null; }
  },
  set(name: string, value: unknown) {
    try { localStorage.setItem(`trivia:${name}`, JSON.stringify(value)); } catch { /* private mode */ }
  },
  drop(name: string) {
    try { localStorage.removeItem(`trivia:${name}`); } catch { /* private mode */ }
  },
};
export interface Persona { name: string; creature: string }
export const lastPersona = () => store.get<Persona>('me');

/** Holds this player's seat for as long as the tab is open, so a second tab can join as someone new. */
async function claimSeat(player: string): Promise<boolean> {
  if (!navigator.locks) return true;
  return new Promise((done) => {
    navigator.locks.request(`trivia:${player}`, { ifAvailable: true }, (lock) => {
      done(lock !== null);
      return lock ? new Promise(() => { /* held until the tab closes */ }) : undefined;
    }).catch(() => done(true));
  });
}


export interface View {
  state: GameState;
  choice: number | null;
  live: boolean;
  /** Several requests in a row have failed. */
  offline: boolean;
  gone: null | 'removed' | 'ended';
}

export class Room {
  view: View;
  private listeners = new Set<() => void>();
  private channel: RealtimeChannel;
  private timer = 0;
  private misses = 0;
  private heardAt = 0;
  private sending = false;
  private closed = false;

  private constructor(private ticket: Ticket, first: Reply) {
    setClock(first.state.now);
    this.view = { state: first.state, choice: first.choice, live: false, offline: false, gone: null };
    this.channel = supabase
      .channel(`trivia:${this.code}`, { config: { private: false, broadcast: { self: false } } })
      .on('broadcast', { event: 'state' }, ({ payload }) => this.hear(payload as GameState))
      .subscribe((status) => {
        this.set({ live: status === 'SUBSCRIBED' });
        this.schedule(status === 'SUBSCRIBED' ? 0 : undefined);
      });
    document.addEventListener('visibilitychange', this.onVisible);
    window.addEventListener('pagehide', this.onHide);
    this.schedule();  // don't wait for the live connection: some networks block it
    this.keepAwake();
  }

  // Getting in -----------------------------------------------------------------------------

  static async create(persona: Persona | null) {
    const reply = await call<Reply & Ticket>('create', {
      p_name: persona?.name ?? '', p_creature: persona?.creature ?? 'fish', p_playing: persona !== null,
    });
    return Room.open(reply, persona);
  }

  static async join(code: string, persona: Persona) {
    const reply = await call<Reply & Ticket>('join', { p_code: code, p_name: persona.name, p_creature: persona.creature });
    return Room.open(reply, persona);
  }

  /** Back into a game this browser already joined, or null if there's nothing to go back to. */
  static async resume(code: string) {
    const ticket = store.get<Ticket>(code);
    if (!ticket || !(await claimSeat(ticket.you))) return null;
    try {
      const reply = await call<Reply>('state', { p_code: code, p_player: ticket.you, p_secret: ticket.secret });
      return new Room(ticket, reply);
    } catch (error) {
      if (problemOf(error) === 'offline') throw error;
      store.drop(code);
      return null;
    }
  }

  private static open({ you, secret, ...reply }: Reply & Ticket, persona: Persona | null) {
    if (persona) store.set('me', persona);
    store.set(reply.state.code, { you, secret });
    void claimSeat(you);
    return new Room({ you, secret }, reply);
  }

  // What the game looks like now -------------------------------------------------------------

  get me() { return this.ticket.you; }
  get code() { return this.view.state.code; }
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  getView = () => this.view;

  private set(change: Partial<View>) {
    this.view = { ...this.view, ...change };
    this.listeners.forEach((tell) => tell());
  }

  /** A live message. Anyone can send one on an open channel, so the next reply has the last word. */
  private hear(state: GameState) {
    const looksRight = state?.code === this.code && state.version > this.view.state.version
      && Array.isArray(state.players) && (state.phase !== 'question' || Array.isArray(state.round?.options));
    if (looksRight && !this.closed) this.show(state);
  }

  /** The database's own reply. Unless we've heard something newer since asking, it's the truth. */
  private accept({ state, choice }: Reply, askedAt: number) {
    const old = state.version < this.view.state.version && askedAt < this.heardAt;
    if (old || this.closed) return;
    setClock(state.now);
    this.show(state, choice);
  }

  private show(state: GameState, choice?: number | null) {
    const before = this.view.state;
    this.heardAt = performance.now();
    const sameQuestion = before.game === state.game && before.round?.turn === state.round?.turn;
    const kept = sameQuestion ? this.view.choice : null;
    this.set({ state, choice: choice ?? (choice === undefined || this.sending ? kept : null) });
    this.schedule();
  }

  // Staying in step ------------------------------------------------------------------------

  /** Live messages do most of the work. Checking in as well keeps us online and catches anything missed. */
  private schedule(wait = this.misses ? Math.min(this.misses * 800, 4000) : this.view.live ? 5000 : 1200) {
    clearTimeout(this.timer);
    if (this.closed) return;
    const { phase, round } = this.view.state;
    if (round?.closesAt && phase !== 'finished') {
      const due = round.closesAt + (phase === 'question' ? 520 : 30) - clock.now();
      if (due > -5000) wait = Math.min(wait, Math.max(due, 200) + Math.random() * 250);
    }
    this.timer = window.setTimeout(() => this.sync(), wait);
  }

  private async sync() {
    const askedAt = performance.now();
    try {
      this.accept(await call<Reply>('state', this.args()), askedAt);
      this.recovered();
    } catch (error) {
      this.failed(error);
    }
    this.schedule();
  }

  private recovered() {
    this.misses = 0;
    if (this.view.offline) this.set({ offline: false });
  }

  private failed(error: unknown) {
    const problem = problemOf(error);
    if (problem === 'not_in_room') return this.close('removed');
    if (problem === 'room_not_found') return this.close('ended');
    if (problem === 'offline' && ++this.misses >= 2 && !this.view.offline) this.set({ offline: true });
  }

  private args(extra: object = {}) {
    return { p_code: this.code, p_player: this.ticket.you, p_secret: this.ticket.secret, ...extra };
  }

  private async act(fn: string, extra?: object) {
    const askedAt = performance.now();
    try {
      this.accept(await call<Reply>(fn, this.args(extra)), askedAt);
      this.recovered();
    } catch (error) {
      this.failed(error);
      this.schedule(300);
    }
  }

  // Playing --------------------------------------------------------------------------------

  /** Shows the pick at once, then keeps trying until it gets through or time is up. */
  async answer(choice: number) {
    const { round, game } = this.view.state;
    if (!round || this.view.choice !== null) return;
    this.sending = true;
    this.set({ choice });
    const stillOn = () => this.view.state.game === game && this.view.state.round?.turn === round.turn
      && this.view.state.phase === 'question' && !this.closed;
    while (stillOn()) {
      const askedAt = performance.now();
      try {
        const reply = await call<Reply>('answer', this.args({ p_turn: round.turn, p_choice: choice }));
        this.sending = false;
        this.accept(reply, askedAt);
        this.recovered();
        return;
      } catch (error) {
        this.failed(error);
        if (problemOf(error) !== 'offline') break;
        await new Promise((again) => setTimeout(again, 400));
      }
    }
    this.sending = false;
  }

  next() {
    const { phase, round } = this.view.state;
    return this.act('next', { p_phase: phase, p_turn: round?.turn ?? 0 });
  }
  start = () => this.act('start');
  again = () => this.act('again');
  remove = (player: string) => this.act('remove', { p_target: player });
  recap = () => call<PastRound[]>('recap', this.args());
  configure(settings: Partial<Settings>) {
    const { state } = this.view;
    this.set({ state: { ...state, settings: { ...state.settings, ...settings } } });
    return this.act('configure', { p_settings: settings });
  }

  // Getting out ----------------------------------------------------------------------------

  leave() {
    void call('leave', this.args({ p_for_good: true })).catch(() => { /* they'll show as away soon enough */ });
    this.close(null);
  }

  private close(gone: View['gone']) {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.timer);
    store.drop(this.code);
    void supabase.removeChannel(this.channel);
    document.removeEventListener('visibilitychange', this.onVisible);
    window.removeEventListener('pagehide', this.onHide);
    if (gone) this.set({ gone });
  }

  private onVisible = () => {
    if (document.visibilityState !== 'visible') return;
    this.keepAwake();
    this.schedule(0);
  };

  private onHide = () => {
    void fetch(`${url}/rest/v1/rpc/trivia_leave`, {
      method: 'POST',
      keepalive: true,
      headers: { 'content-type': 'application/json', apikey: key },
      body: JSON.stringify(this.args({ p_for_good: false })),
    }).catch(() => { /* the page is closing */ });
  };

  /** Stops phones from locking between questions. */
  private keepAwake() {
    navigator.wakeLock?.request('screen').catch(() => { /* low battery, or not allowed here */ });
  }
}
