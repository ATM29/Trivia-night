import { useEffect, useRef } from 'react';
import { Bar, HostDock, LETTERS, number, Who } from '../parts';
import { Page } from '../Stage';
import type { GameState, Room } from '../room';
import { getLanguage, t } from '../i18n';
import { arabicRound } from '../questions.ar';

/** The tide goes out, and only the right answer still holds water. */
export function Reveal({ room, state }: { room: Room; state: GameState }) {
  const round = state.round!;
  const display = arabicRound(round, getLanguage());
  const picks = round.picks ?? [];
  const me = state.players.find((p) => p.id === room.me);
  const last = round.turn === round.total;

  // On a small phone the right answer can be below the fold, so bring it up once the wave has gone.
  const rightOne = useRef<HTMLLIElement>(null);
  useEffect(() => {
    const timer = setTimeout(() => {
      const el = rightOne.current;
      const scroller = el?.closest('.scroller');
      if (!el || !scroller || scroller.scrollTop > 0) return;
      const over = el.offsetTop + el.offsetHeight + 90 - scroller.clientHeight;
      if (over > 0) scroller.scrollTo({ top: Math.min(over, el.offsetTop - 16), behavior: 'smooth' });
    }, 2300);
    return () => clearTimeout(timer);
  }, []);

  return (
    <Page className="reveal" dock={
      <HostDock room={room} state={state} action={t(last ? 'See who won' : 'Show the scores')} onGo={() => room.next()} />
    }>
      <Bar left={`${number(round.turn)} ${t('of')} ${number(round.total)}`} right={me?.playing && <span className="score">{number(me.score)} {t('points')}</span>} />
      <div className="verdict"><Verdict room={room} state={state} /></div>
      <h1 className="asked">{display.prompt}</h1>
      <ol className="results">
        {display.options.map((option, i) => {
          const right = i === round.answer;
          const who = picks.filter((p) => p.choice === i);
          return (
            <li key={i} ref={right ? rightOne : undefined} className={right ? 'result pool' : 'result'} data-right={right || undefined}>
              <span className="letter">{getLanguage() === 'ar' ? ['أ', 'ب', 'ج', 'د'][i] : LETTERS[i]}</span>
              <div className="said">
                <strong>{option}</strong>
                {right && <p>{display.fact}</p>}
              </div>
              {who.length > 0 && <Who picks={who} players={state.players} me={room.me} />}
              {right && who.length === 0 && picks.length > 0 && <p className="nobody">{t('Nobody picked this one')}</p>}
            </li>
          );
        })}
      </ol>
    </Page>
  );
}

function Verdict({ room, state }: { room: Room; state: GameState }) {
  const round = state.round!;
  const picks = round.picks ?? [];
  const me = state.players.find((p) => p.id === room.me);
  const correct = picks.filter((p) => p.choice === round.answer);

  if (!me?.playing) {
    const playing = state.players.filter((p) => p.playing && (p.online || picks.some((g) => g.player === p.id))).length;
    return <p className="big">{correct.length === 0 ? t('Nobody got it') : correct.length === playing ? t('Everyone got it') : `${correct.length} of ${playing} got it`}</p>;
  }
  const mine = picks.find((p) => p.player === me.id);
  if (!mine) return <p className="big">{t('Out of time')}</p>;
  if (mine.choice !== round.answer) return <p className="big">{t('Not this time')}</p>;
  const praise = me.streak > 1 ? `${me.streak} in a row` : correct.length > 1 && correct[0] === mine ? t('Fastest of all') : t('You got it');
  return <><p className="big">+{number(mine.points)}</p><p>{praise}</p></>;
}
