import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Icon } from '../Icon';
import { Bar, fitted, LETTERS, listed, number, useReached, useViewport } from '../parts';
import { Page, useWater } from '../Stage';
import { clock, type GameState, type Room } from '../room';
import { getLanguage, t } from '../i18n';
import { arabicRound } from '../questions.ar';

export function Question({ room, state, choice }: { room: Room; state: GameState; choice: number | null }) {
  const water = useWater();
  const round = state.round!;
  const display = arabicRound(round, getLanguage());
  const closesAt = round.closesAt ?? round.opensAt + 20_000;
  const open = useReached(round.opensAt + 40);
  const over = useReached(closesAt);
  const [optionsIn] = useState(() => round.opensAt - 420 - clock.now());
  const [touch, setTouch] = useState({ x: '50%', y: '50%' });
  const viewport = useViewport();

  const crew = state.players.filter((p) => p.playing && (p.online || p.answered));
  const playing = state.players.find((p) => p.id === room.me)?.playing ?? false;
  const pending = crew.filter((p) => !p.answered && p.id !== room.me);
  const canAnswer = playing && open && !over && choice === null;

  // Every time someone locks in, their creature leaps out of the water.
  const answered = crew.filter((p) => p.answered).map((p) => p.id);
  const seen = useRef(new Set(answered));
  useEffect(() => {
    crew.forEach((p, i) => {
      if (!p.answered || seen.current.has(p.id)) return;
      seen.current.add(p.id);
      water.leap(p.creature, (i + 0.5) / crew.length);
    });
  }, [answered.join()]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!canAnswer) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      const i = Math.max('1234'.indexOf(e.key), 'abcd'.indexOf(e.key.toLowerCase()));
      if (i >= 0) void room.answer(i);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canAnswer, room]);

  return (
    <Page tide={{ from: round.opensAt, to: closesAt }} className="question">
      <Bar left={`${number(round.turn)} ${t('of')} ${number(round.total)}`} right={
        crew.length <= 8
          ? <ul className="crew" aria-label={t(`${number(answered.length)} of ${number(crew.length)} have answered`)}>
              {crew.map((p) => <li key={p.id} data-in={p.answered || (p.id === room.me && choice !== null) || undefined}><Icon name={p.creature} /></li>)}
            </ul>
          : `${answered.length} of ${crew.length} in`
      } />
      <div className="ask">
        <h1 className="prompt" style={{ fontSize: fitted(display.prompt, viewport, 0.36) }}>{display.prompt}</h1>
        <p className="status" role="status">
          {over ? t('Time’s up')
            : choice !== null ? (pending.length ? <>{t('Locked in. Waiting for')} <bdi>{listed(pending.map((p) => p.name))}</bdi></> : t('Locked in'))
              : !playing ? t('Answer on your phone') : ''}
        </p>
      </div>
      <ol className="options" style={{ '--in': `${optionsIn}ms`, '--x': touch.x, '--y': touch.y } as CSSProperties}>
        {display.options.map((option, i) => (
          <li key={i} style={{ '--i': i } as CSSProperties}>
            <button disabled={!canAnswer} data-picked={choice === i || undefined} data-passed={(choice !== null && choice !== i) || undefined}
              onClick={(e) => {
                const box = e.currentTarget.getBoundingClientRect();
                if (e.clientX) setTouch({ x: `${e.clientX - box.left}px`, y: `${e.clientY - box.top}px` });
                void room.answer(i);
              }}>
              <span className="letter">{getLanguage() === 'ar' ? ['أ', 'ب', 'ج', 'د'][i] : LETTERS[i]}</span>
              <span>{option}</span>
            </button>
          </li>
        ))}
      </ol>
      <div className="gauge" aria-hidden="true" />
    </Page>
  );
}
