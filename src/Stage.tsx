// Pages, and the wave that carries you between them.
import {
  createContext, useContext, useEffect, useLayoutEffect, useRef, useState,
  type CSSProperties, type ReactNode, type SyntheticEvent,
} from 'react';
import { flushSync } from 'react-dom';
import type { Colours } from './topics';
import { Water, type Tide } from './water';

export interface Scene {
  id: string;
  colours: Colours;
  page: ReactNode;
  /** Shown while everything is underwater. */
  card?: ReactNode;
  /** How long the wave takes to rise and fall, and how long to stay under. */
  rise?: number;
  hold?: number;
  fall?: number;
  /** Server time the wave should have started falling by. */
  until?: number;
}

const WaterContext = createContext(new Water());
export const useWater = () => useContext(WaterContext);

const paint = ({ pale, mid, deep }: Colours) => ({ '--pale': pale, '--mid': mid, '--deep': deep }) as CSSProperties;

export function Stage({ scene }: { scene: Scene }) {
  const [water] = useState(() => new Water());
  const stage = useRef<HTMLDivElement>(null);
  const [shownId, setShownId] = useState(scene.id);
  const [wave, setWave] = useState<Scene | null>(null);

  // The old page stays exactly as it was until it's underwater.
  const shown = useRef(scene);
  if (scene.id === shownId) shown.current = scene;
  const latest = useRef(scene);
  latest.current = scene;
  const current = shown.current;

  useLayoutEffect(() => water.mount(stage.current!), [water]);

  useEffect(() => {
    if (!wave && scene.id !== shownId) setWave(scene);
  }, [scene, shownId, wave]);

  useEffect(() => {
    document.documentElement.style.backgroundColor = current.colours.pale;
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', current.colours.pale);
  }, [current.colours.pale]);

  return (
    <WaterContext.Provider value={water}>
      <main ref={stage} className="stage"
        onPointerDown={(e) => water.touch(e.clientX, e.clientY)}>
        <div key={shownId} className="page" style={paint(current.colours)}>{current.page}</div>
        {wave && (
          <Wave key={wave.id} to={wave} surge={wave.colours.deep === current.colours.deep || wave.id === shownId}
            covered={() => flushSync(() => setShownId(latest.current.id))}
            done={() => setWave(null)} />
        )}
      </main>
    </WaterContext.Provider>
  );
}

function Wave({ to, surge, covered, done }: { to: Scene; surge: boolean; covered: () => void; done: () => void }) {
  const water = useWater();
  const root = useRef<HTMLDivElement>(null);
  const callbacks = useRef({ covered, done });
  callbacks.current = { covered, done };

  useLayoutEffect(() => {
    const layer = (name: string) => root.current!.querySelector<HTMLElement>(`.${name}`)!;
    water.travel(
      { root: root.current!, foam: layer('foam'), film: layer('film'), body: layer('body'), card: layer('card') },
      {
        surge,
        riseMs: to.rise ?? 850,
        fallMs: to.fall ?? 1050,
        until: to.until ?? 0,
        hold: to.hold ?? 80,
        covered: () => callbacks.current.covered(),
        done: () => callbacks.current.done(),
      },
    );
    // One wave per scene: it keeps the timing it started with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div ref={root} className="wave" style={paint(to.colours)}>
      <div className="foam" />
      <div className="film" />
      <div className="body"><div className="card">{to.card}</div></div>
    </div>
  );
}

/**
 * One screenful, drawn twice: once dry and once underwater. Only the dry copy is real; the wet one
 * is a picture of it that ignores clicks and screen readers.
 */
export function Page({ tide, dock, className = '', children }: {
  tide?: Tide; dock?: ReactNode; className?: string; children: ReactNode;
}) {
  const water = useWater();
  const scroller = useRef<HTMLDivElement>(null);
  const dry = useRef<HTMLDivElement>(null);
  const wet = useRef<HTMLDivElement>(null);
  const swell = useRef<HTMLDivElement>(null);
  const spray = useRef<HTMLDivElement>(null);
  const dockBody = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    water.show({
      scroller: scroller.current!, dry: dry.current!, wet: wet.current!,
      swell: swell.current!, spray: spray.current!, dock: dockBody.current, tide: tide ?? 'dock',
    });
  });

  return (
    <>
      <div className={`scroller ${className} ${dock ? 'docked' : ''}`} ref={scroller}>
        <div className="sheet">
          {!dock && <div className="swell" ref={swell} />}
          <div className="spray" ref={spray} aria-hidden="true" />
          <div className="copy dry" ref={dry} {...mirrored(wet)}>{children}</div>
          <div className="copy wet" ref={wet} inert aria-hidden="true">{children}</div>
        </div>
      </div>
      {dock && (
        <>
          <div className="swell" ref={swell} />
          <div className="dock"><div className="dock-body" ref={dockBody}>{dock}</div></div>
        </>
      )}
    </>
  );
}

/** Shows hover, focus and press on the underwater copy too. */
function mirrored(wet: { current: HTMLElement | null }) {
  const controls = 'button, a, input';
  const mark = (name: string, on: boolean) => (event: SyntheticEvent<HTMLElement>) => {
    const target = (event.target as HTMLElement).closest(controls);
    if (!target || !wet.current) return;
    const i = Array.from(event.currentTarget.querySelectorAll(controls)).indexOf(target);
    const twin = wet.current.querySelectorAll<HTMLElement>(controls)[i];
    const show = on && (name !== 'data-focus' || target.matches(':focus-visible'));
    twin?.toggleAttribute(name, show);
  };
  return {
    onPointerOver: mark('data-hover', true),
    onPointerOut: mark('data-hover', false),
    onFocus: mark('data-focus', true),
    onBlur: mark('data-focus', false),
  };
}
