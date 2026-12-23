import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { Icon } from './Icon';
import { Code } from './pages/Code';
import { Finale } from './pages/Finale';
import { Home } from './pages/Home';
import { Lobby } from './pages/Lobby';
import { Question } from './pages/Question';
import { Reveal } from './pages/Reveal';
import { Setup } from './pages/Setup';
import { Standings } from './pages/Standings';
import { You } from './pages/You';
import { peek, Room, type Peek, type View } from './room';
import { Page, Stage, type Scene } from './Stage';
import { HOME, topicOf } from './topics';
import { LanguageButton, t, useLanguage } from './i18n';

function ReadyCountdown() {
  const language = useLanguage();
  return <div className="ready-countdown">
    <p className="shout">{t('Everyone’s in')}</p>
    <div className="count-sequence" aria-hidden="true">
      <span>3</span><span>2</span><span>1</span><span>{language === 'ar' ? 'انطلق!' : 'Go!'}</span>
    </div>
    <span className="sr-only" aria-live="polite">{language === 'ar' ? 'ثلاثة، اثنان، واحد، انطلق!' : 'Three, two, one, go!'}</span>
  </div>;
}

type Place =
  | { at: 'opening' }
  | { at: 'home'; notice?: string }
  | { at: 'code'; first?: string }
  | { at: 'host' }
  | { at: 'join'; game: Peek }
  | { at: 'room'; room: Room };

const appBase = import.meta.env.BASE_URL;
const appPath = (path = '') => `${appBase}${path}`;
const codeInAddress = () => {
  let path = location.pathname;
  try { path = sessionStorage.getItem('trivia:route') ?? path; } catch { /* storage can be disabled */ }
  const withinApp = path.startsWith(appBase) ? path.slice(appBase.length) : path.replace(/^\//, '');
  return withinApp.match(/^([a-z]{4})\/?$/i)?.[1].toUpperCase();
};

export function App() {
  const language = useLanguage();
  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
  }, [language]);
  const [place, setPlace] = useState<Place>({ at: codeInAddress() ? 'opening' : 'home' });

  // Opened from an invite: straight back into the game if they were in it, otherwise in through the door.
  useEffect(() => {
    const code = codeInAddress();
    try { sessionStorage.removeItem('trivia:route'); } catch { /* storage can be disabled */ }
    if (!code) return;
    let current = true;
    const open = async () => {
      try {
        const room = await Room.resume(code);
        if (!current) return;
        if (room) return setPlace({ at: 'room', room });
        const game = await peek(code);
        if (current) setPlace(game ? { at: 'join', game } : { at: 'code', first: code });
      } catch {
        if (current) setTimeout(open, 1500);
      }
    };
    void open();
    return () => { current = false; };
  }, []);

  const room = place.at === 'room' ? place.room : null;
  const view = useSyncExternalStore(room?.subscribe ?? noStore, room?.getView ?? noView);
  const [setup, setSetup] = useState(false);
  const origin = useInviteOrigin();

  const goHome = useCallback((notice?: string) => {
    history.replaceState(null, '', appPath());
    setPlace({ at: 'home', notice });
  }, []);
  const enter = useCallback((next: Room) => {
    history.replaceState(null, '', appPath(next.code));
    history.pushState(null, '', appPath(next.code));  // something for a stray back-swipe to use up
    setSetup(false);
    setPlace({ at: 'room', room: next });
  }, []);
  const onFound = useCallback((game: Peek) => setPlace({ at: 'join', game }), []);
  const visit = (next: Place) => { history.pushState(null, '', appPath()); setPlace(next); };

  useEffect(() => {
    // A stray back-swipe shouldn't drop anyone out of a game. There's a Leave button for that.
    const onBack = () => {
      if (room) return history.pushState(null, '', appPath(room.code));
      history.replaceState(null, '', appPath());
      setPlace({ at: 'home' });
    };
    window.addEventListener('popstate', onBack);
    return () => window.removeEventListener('popstate', onBack);
  }, [room]);
  useEffect(() => {
    if (view?.gone) goHome(view.gone === 'removed' ? 'The host took you out of that game.' : 'That game has ended.');
  }, [view?.gone, goHome]);
  useEffect(() => {
    if (view && view.state.phase !== 'lobby') setSetup(false);
  }, [view]);

  let scene: Scene;
  if (room && view) {
    scene = sceneFor(room, view, {
      setup, setSetup, link: `${origin}${appPath(room.code)}`,
      leave: () => { room.leave(); goHome(); },
    });
  } else {
    const page = {
      opening: () => <Page tide={{ share: 0.3 }}>{null}</Page>,
      home: () => <Home notice={place.at === 'home' ? place.notice : undefined}
        onHost={() => visit({ at: 'host' })} onJoin={() => visit({ at: 'code' })} />,
      code: () => <Code first={place.at === 'code' ? place.first : undefined} onFound={onFound} onBack={() => goHome()} />,
      host: () => <You onGo={async (persona) => enter(await Room.create(persona))}
        onWatch={async () => enter(await Room.create(null))} onBack={() => goHome()} />,
      join: () => place.at === 'join' && (
        <You joining={{ host: place.game.host }} taken={place.game.creatures} onBack={() => goHome()}
          onGo={async (persona) => enter(await Room.join(place.game.code, persona))} />
      ),
      room: () => null,
    }[place.at];
    scene = { id: place.at, colours: HOME, page: page(), rise: 620, fall: 950 };
  }

  return (
    <>
      <Stage scene={scene} />
      <LanguageButton />
      {view?.offline && <p className="toast" role="alert">{t('Lost the connection. Trying again…')}</p>}
    </>
  );
}

const noStore = () => () => { /* nothing to listen to outside a game */ };
const noView = () => null;

function sceneFor(room: Room, { state, choice }: View, { setup, setSetup, link, leave }: {
  setup: boolean; setSetup: (open: boolean) => void; link: string; leave: () => void;
}): Scene {
  const { round, game, phase } = state;
  const topic = round ? topicOf(round.category) : HOME;
  const turn = `${game}-${round?.turn}`;

  switch (phase) {
    case 'lobby':
      return setup && state.hostId === room.me
        ? { id: 'setup', colours: HOME, rise: 520, fall: 700, page: <Setup room={room} state={state} onDone={() => setSetup(false)} /> }
        : {
          id: `lobby-${game}`, colours: HOME, rise: 620, fall: 950,
          page: <Lobby room={room} state={state} link={link} onSetup={() => setSetup(true)} onLeave={leave} />,
        };
    case 'question':
      return {
        id: `question-${turn}`, colours: topic, rise: 1000, fall: 1000, until: round!.opensAt - 1850,
        page: <Question room={room} state={state} choice={choice} />,
        card: (
          <div className="topic-card">
            <Icon name={topicOf(round!.category).icon} />
            <h2>{t(topicOf(round!.category).name)}</h2>
            <p>{round!.turn === round!.total ? t('Last question') : `${t('Question')} ${round!.turn}`}</p>
          </div>
        ),
      };
    case 'reveal': {
      const everyone = state.players.filter((p) => p.playing && p.online).every((p) => p.answered);
      return {
        id: `reveal-${turn}`, colours: topic, rise: 620, hold: everyone ? 3600 : 1500, fall: 1900,
        page: <Reveal room={room} state={state} />,
        card: everyone ? <ReadyCountdown /> : <p className="shout">{t('Time’s up')}</p>,
      };
    }
    case 'standings':
      return {
        id: `standings-${turn}`, colours: topic, rise: 760, fall: 1150,
        page: <Standings room={room} state={state} />,
      };
    case 'finished':
      return {
        id: `finale-${game}`, colours: HOME, rise: 1000, hold: 1500, fall: 1500,
        page: <Finale room={room} state={state} onLeave={leave} />,
        card: <p className="shout">And the winner is</p>,
      };
  }
}

/** Phones can't open "localhost", so when the game runs on this computer the invite uses its Wi-Fi address. */
function useInviteOrigin() {
  const [origin, setOrigin] = useState(location.origin);
  useEffect(() => {
    if (!['localhost', '127.0.0.1'].includes(location.hostname)) return;
    fetch('/party.json').then((r) => r.json()).then((party) => setOrigin(party.address)).catch(() => { /* not a local party */ });
  }, []);
  return origin;
}
