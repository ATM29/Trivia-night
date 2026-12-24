import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Icon } from '../Icon';
import { Bar, fitted, HostDock, isSideways, listed, number, ordinal, ranked, useAfter, useViewport, Who } from '../parts';
import { Page } from '../Stage';
import type { GameState, PastRound, Room } from '../room';
import { topicOf } from '../topics';
import { getLanguage, t } from '../i18n';
import { arabicRound } from '../questions.ar';

export function Finale({ room, state, onLeave }: { room: Room; state: GameState; onLeave: () => void }) {
  const all = ranked(state.players);
  const winners = all.filter((r) => r.place === 1 && r.score > 0);
  const mine = all.find((r) => r.player.id === room.me);
  const poured = useAfter(700);
  const viewport = useViewport();
  const recap = useRef<HTMLDivElement>(null);
  const top = all.slice(0, 3);
  const size = Math.round(Math.min(viewport.w / 3.7, viewport.h * 0.15, 160));
  const titleSpace = isSideways(viewport) ? { w: viewport.w * 0.4, h: viewport.h } : viewport;

  const won = winners.some((r) => r.player.id === room.me);
  const names = [...(won ? [t('You')] : []), ...winners.filter((r) => r.player.id !== room.me).map((r) => r.player.name)];
  const title = winners.length === 0 ? t('Nobody scored') : getLanguage() === 'ar'
    ? `${listed(names)} ${winners.length > 1 ? 'تعادلوا' : won ? 'فزت' : 'فاز'}`
    : `${listed(names)} ${winners.length > 1 ? 'tie' : won ? 'win' : 'wins'}`;

  return (
    <Page className="finale" dock={<HostDock room={room} state={state} action={t('Play again')} onGo={() => room.again()} />}>
      <Bar left={<button className="link" onClick={onLeave}>{t('Leave')}</button>} right={
        <button className="link" onClick={() => recap.current?.scrollIntoView({ behavior: 'smooth' })}>{t('Who picked what')}</button>
      } />
      <div className="podium-page">
        <div className="headline">
          <h1 className="winner" style={{ fontSize: fitted(title, titleSpace, 0.24, 0.165, 0.17) }}>{title}</h1>
          {mine && mine.place > 1 && <p>{getLanguage() === 'ar' ? `حصلت على ${ordinal(mine.place)} برصيد ${number(mine.score)} نقطة` : `You came ${ordinal(mine.place)} with ${number(mine.score)}`}</p>}
        </div>
        <ol className="podium" style={{ '--creature': `${size}px`, '--n': top.length } as CSSProperties}>
          {top.map(({ player, score, place }, i) => (
            <li key={player.id} className="pool" data-from="0" data-fill={poured ? 1 : 0} style={{ '--place': place, '--column': top.length === 1 ? 0 : [1, 0, 2][i] } as CSSProperties}>
              <div className="floater" data-id={player.id} data-size={size} data-depth={-size * 0.14} style={{ width: size }}><Icon name={player.creature} /></div>
              <div className="plinth">
                <strong>{ordinal(place)}</strong>
                <bdi>{player.name}</bdi>
                <span className="score">{number(score)}</span>
              </div>
            </li>
          ))}
        </ol>
      </div>
      {all.length > 3 && (
        <ol className="rest">
          {all.slice(3).map(({ player, score, place }) => (
            <li key={player.id} data-me={player.id === room.me || undefined}>
              <span>{ordinal(place)}</span><Icon name={player.creature} /><bdi>{player.name}</bdi><span className="score">{number(score)}</span>
            </li>
          ))}
        </ol>
      )}
      <div ref={recap}><Recap room={room} state={state} /></div>
    </Page>
  );
}

/** Every question again, with who picked what. */
function Recap({ room, state }: { room: Room; state: GameState }) {
  const [rounds, setRounds] = useState<PastRound[]>([]);
  useEffect(() => {
    let timer = 0;
    const load = () => room.recap().then(setRounds).catch(() => { timer = window.setTimeout(load, 2000); });
    void load();
    return () => clearTimeout(timer);
  }, [room, state.game]);
  if (!rounds.length) return null;
  return (
    <section className="recap">
      <h2 className="heading">{t('Who picked what')}</h2>
      <ol>
        {rounds.map((r) => {
          const display = arabicRound(r, getLanguage());
          return <li key={r.turn}>
            <p className="recap-topic"><Icon name={topicOf(r.category).icon} />{t(topicOf(r.category).name)}</p>
            <h3>{display.prompt}</h3>
            <ul className="recap-picks">
              {display.options.map((option, i) => {
                const who = r.picks.filter((p) => p.choice === i);
                const right = i === r.answer;
                return (right || who.length > 0) && (
                  <li key={i} className={right ? 'pool' : ''} data-right={right || undefined}>
                    <strong>{option}</strong>
                    {who.length ? <Who picks={who} players={state.players} me={room.me} /> : <p>{t('Nobody got it')}</p>}
                  </li>
                );
              })}
            </ul>
          </li>;
        })}
      </ol>
    </section>
  );
}
