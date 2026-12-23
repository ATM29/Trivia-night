import { useEffect, useRef, useState } from 'react';
import { Bar } from '../parts';
import { Page } from '../Stage';
import { peek, problemOf, type Peek } from '../room';
import { t } from '../i18n';

const LENGTH = 4;

/** The water rises a step with every letter. Four letters and it checks by itself. */
export function Code({ first = '', onFound, onBack }: { first?: string; onFound: (game: Peek) => void; onBack: () => void }) {
  const [code, setCode] = useState(first);
  const [trouble, setTrouble] = useState(first ? `There’s no game with the code ${first}. It may have ended.` : '');
  const input = useRef<HTMLInputElement>(null);
  const tried = useRef(first);

  useEffect(() => {
    if (code.length < LENGTH || tried.current === code) return;
    tried.current = code;
    let current = true;
    peek(code)
      .then((game) => {
        if (!current) return;
        if (game) onFound(game);
        else setTrouble(`There’s no game with the code ${code}. Check it and try again.`);
      })
      .catch((error) => {
        tried.current = '';
        if (current && problemOf(error) === 'offline') setTrouble('Couldn’t connect. Check your internet and try again.');
      });
    return () => { current = false; };
  }, [code, onFound]);

  const type = (value: string) => {
    const typed = value.includes('/') ? value.replace(/\/+$/, '').split('/').at(-1)! : value;
    setCode(typed.replace(/[^a-z]/gi, '').toUpperCase().slice(0, LENGTH));
    setTrouble('');
    tried.current = '';
  };

  return (
    <Page tide={{ share: trouble ? 0.07 : 0.1 + code.length * 0.08 }} className="code-page">
      <Bar left={<button className="link" onClick={onBack}>{t('Back')}</button>} />
      <div className="middle">
        <h1 className="heading">{t('What’s the code?')}</h1>
        <label className="slots" onClick={() => input.current?.focus()}>
          {Array.from({ length: LENGTH }, (_, i) => (
            <span key={i} data-next={i === code.length || undefined}>{code[i] ?? ''}</span>
          ))}
          <input ref={input} value={code} onChange={(e) => type(e.target.value)} autoFocus aria-label={t('Game code')}
            autoCapitalize="characters" autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="go" />
        </label>
        <p className="hint" role="status">{t(trouble || 'It’s on the host’s screen.')}</p>
      </div>
    </Page>
  );
}
