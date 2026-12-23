import { useState } from 'react';
import { Icon } from '../Icon';
import { Bar, useSpot, useViewport } from '../parts';
import { Page } from '../Stage';
import { lastPersona, problemOf, type Persona, type Problem } from '../room';
import { CREATURES } from '../topics';
import { getLanguage, t } from '../i18n';

const all = Object.keys(CREATURES);
const TROUBLE: Partial<Record<Problem, string>> = {
  offline: 'Couldn’t connect. Check your internet and try again.',
  room_full: 'This game is full.',
  room_not_found: 'This game has ended.',
};

export function You({ joining, taken = [], onGo, onWatch, onBack }: {
  joining?: { host: string | null };
  taken?: string[];
  onGo: (persona: Persona) => Promise<void>;
  onWatch?: () => Promise<void>;
  onBack: () => void;
}) {
  const free = all.filter((c) => !taken.includes(c));
  const isTaken = (c: string) => free.length > 0 && taken.includes(c);
  const [name, setName] = useState(() => lastPersona()?.name ?? '');
  const [creature, setCreature] = useState(() => {
    const usual = lastPersona()?.creature;
    const choices = free.length ? free : all;
    return usual && choices.includes(usual) ? usual : choices[Math.floor(Math.random() * Math.min(12, choices.length))];
  });
  const [trouble, setTrouble] = useState('');
  const [busy, setBusy] = useState(false);
  const { w, h } = useViewport();
  const ready = name.trim() !== '';
  // The one you picked floats in the gap above the button, if there is one.
  const [berth, gap] = useSpot();
  const size = Math.round(Math.min(w * 0.3, gap.height * 0.86, 170));
  const floats = size >= 48;
  const surface = gap.top + gap.height * (ready ? 0.46 : 0.56);

  const go = async (enter: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setTrouble('');
    try {
      await enter();
    } catch (error) {
      setTrouble(TROUBLE[problemOf(error)] ?? 'That didn’t work. Try again.');
      setBusy(false);
    }
  };

  return (
    <Page tide={{ share: floats ? 1 - surface / h : 0.3 }} className="you">
      <Bar left={<button className="link" onClick={onBack}>{t('Back')}</button>}
        right={joining?.host ? getLanguage() === 'ar' ? <>جارٍ الانضمام إلى لعبة مع <bdi>{joining.host}</bdi></> : <>Joining <bdi>{joining.host}</bdi>’s game</> : joining ? t('Joining the game') : t('Hosting a game')} />
      <form className="you-form" onSubmit={(e) => { e.preventDefault(); if (ready) void go(() => onGo({ name: name.trim(), creature })); }}>
        <label className="field">
          <span>{t('Your name')}</span>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={16} dir="auto"
            autoFocus={!name} autoComplete="given-name" autoCapitalize="words" spellCheck={false} enterKeyHint="go" />
        </label>
        <fieldset className="creatures">
          <legend>{t('Your creature')}</legend>
          <div>
            {all.map((c) => (
              <button type="button" key={c} aria-label={CREATURES[c]} title={CREATURES[c]} aria-pressed={c === creature}
                disabled={isTaken(c)} onClick={() => setCreature(c)}>
                <Icon name={c} />
              </button>
            ))}
          </div>
        </fieldset>
        <div className="berth" ref={berth} />
        {floats && (
          <div className="floater" data-id={creature} data-size={size} data-depth={size * 0.06} data-drop="true" style={{ width: size }}>
            <Icon name={creature} />
          </div>
        )}
        <div className="stack">
          {trouble && <p className="hint" role="alert">{t(trouble)}</p>}
          <button className="solid" disabled={!ready || busy}>{joining ? t('Join the game') : t('Open the game')}</button>
          {onWatch && (
            <button type="button" className="link" disabled={busy} onClick={() => void go(onWatch)}>
              {t('Not playing? Use this as the big screen')}
            </button>
          )}
        </div>
      </form>
    </Page>
  );
}
