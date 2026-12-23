import { useEffect } from 'react';
import { isWide, margin, useSpot, useViewport } from '../parts';
import { Page, useWater } from '../Stage';
import { CREATURES } from '../topics';
import { t } from '../i18n';

export function Home({ notice, onHost, onJoin }: { notice?: string; onHost: () => void; onJoin: () => void }) {
  const water = useWater();
  useEffect(() => {
    const creatures = Object.keys(CREATURES).sort(() => Math.random() - 0.5);
    let timer = 0;
    const next = (wait: number) => {
      timer = window.setTimeout(() => {
        if (document.visibilityState === 'visible') water.leap(creatures[0], 0.12 + Math.random() * 0.76, 0.42);
        creatures.push(creatures.shift()!);
        next(1800 + Math.random() * 2200);
      }, wait);
    };
    next(1400);
    return () => clearTimeout(timer);
  }, [water]);

  // The title floats, half under, with the buttons well below it.
  const viewport = useViewport();
  const { w, h } = viewport;
  const [foot, { height }] = useSpot();
  const room = w - 2 * margin(w);
  const size = isWide(viewport) ? Math.min(room / 6.05, h * 0.4) : Math.min(room / 2.98, h * 0.25);
  const under = size * 0.47;
  const level = Math.max(h * 0.46, height + 20 + under + 18);

  return (
    <Page tide={{ share: level / h }} className="home">
      <h1 className="title" style={{ fontSize: size, bottom: level - under }}><span>{t('Trivia')}</span> <span>{t('Night')}</span></h1>
      <div className="home-foot" ref={foot}>
        <p>{notice ? t(notice) : t('Music, history, Disney, Marvel and more. Everyone plays on their own phone.')}</p>
        <div className="stack">
          <button className="solid" onClick={onHost}>{t('Host a game')}</button>
          <button className="ghost" onClick={onJoin}>{t('Join with a code')}</button>
        </div>
      </div>
    </Page>
  );
}
