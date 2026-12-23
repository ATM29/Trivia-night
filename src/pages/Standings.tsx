import { useEffect, useState, type CSSProperties } from 'react';
import { Icon } from '../Icon';
import { Bar, HostDock, listed, number, ordinal, ranked, useAfter } from '../parts';
import { Page } from '../Stage';
import type { GameState, Player, Room } from '../room';
import { getLanguage, t } from '../i18n';

const FULL = 1.02; // the leader's bar runs off the edge of the screen

/** Everyone's score as a bar of water. The new points pour in, then the rows change places. */
export function Standings({ room, state }: { room: Room; state: GameState }) {
  const round = state.round!;
  const poured = useAfter(1000);
  const sorted = useAfter(1900);
  const gained = (p: Player) => round.picks?.find((g) => g.player === p.id)?.points ?? 0;
  const now = ranked(state.players);
  const before = ranked(state.players, (p) => p.score - gained(p));
  const order = sorted ? now : before;
  const most = Math.max(1, now[0]?.score ?? 0);

  return (
    <Page className="standings" dock={<HostDock room={room} state={state} action={t('Next question')} onGo={() => room.next()} />}>
      <Bar left={getLanguage() === 'ar' ? `بعد السؤال ${number(round.turn)} من ${number(round.total)}` : `After ${round.turn} of ${round.total}`} />
      <Headline now={now} me={room.me} />
      <ol className="scores" style={{ '--n': now.length } as CSSProperties}>
        {now.map(({ player, score }) => {
          const old = score - gained(player);
          const row = order.findIndex((o) => o.player.id === player.id);
          return (
            <li key={player.id} className="pool" data-edge="right" data-me={player.id === room.me || undefined}
              data-from={(old / most) * FULL} data-fill={((poured ? score : old) / most) * FULL}
              style={{ '--row': row } as CSSProperties}>
              <Icon name={player.creature} />
              <bdi>{player.name}</bdi>
              <Count from={old} to={poured ? score : old} />
            </li>
          );
        })}
      </ol>
    </Page>
  );
}

function Headline({ now, me }: { now: ReturnType<typeof ranked>; me: string }) {
  const lead = now.filter((r) => r.place === 1);
  const mine = now.find((r) => r.player.id === me);
  const next = now.find((r) => r.place > 1);
  const name = (r: (typeof now)[number]) => (r.player.id === me ? t('You') : r.player.name);
  let title: string;
  if (!lead.length || lead[0].score === 0) title = t('Nobody’s scored yet');
  else if (getLanguage() === 'ar') title = lead.length > 1
    ? `${listed(lead.map(name))} متعادلون في الصدارة`
    : !next ? `${name(lead[0])} لديه ${number(lead[0].score)} نقطة`
      : `${name(lead[0])} يتقدم بـ ${number(lead[0].score - next.score)} نقطة`;
  else if (lead.length > 1) title = lead.some((r) => r.player.id === me)
    ? `You’re level with ${listed(lead.filter((r) => r.player.id !== me).map(name))}`
    : `${listed(lead.map(name))} are level`;
  else if (!next) title = `${name(lead[0])} ${lead[0].player.id === me ? 'have' : 'has'} ${number(lead[0].score)}`;
  else title = `${name(lead[0])} ${lead[0].player.id === me ? 'lead' : 'leads'} by ${number(lead[0].score - next.score)}`;

  const above = mine && now.filter((r) => r.score > mine.score).at(-1);
  return (
    <div className="headline">
      <h1 className="heading">{title}</h1>
      {mine && above && <p>{getLanguage() === 'ar' ? `أنت في ${ordinal(mine.place)}، يفصلك ${number(above.score - mine.score)} نقطة عن` : `You’re ${ordinal(mine.place)}, ${number(above.score - mine.score)} behind`} <bdi>{above.player.name}</bdi></p>}
    </div>
  );
}

function Count({ from, to }: { from: number; to: number }) {
  const [value, setValue] = useState(from);
  useEffect(() => {
    if (to === from) return;
    const started = performance.now();
    let id = requestAnimationFrame(function step(now) {
      const t = Math.min(1, (now - started) / 900);
      setValue(Math.round(from + (to - from) * (1 - (1 - t) ** 3)));
      if (t < 1) id = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(id);
  }, [from, to]);
  return <span className="score">{number(value)}</span>;
}
