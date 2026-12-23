import { Icon } from '../Icon';
import { Page } from '../Stage';
import { number } from '../parts';
import type { GameState, Room, Settings } from '../room';
import { TOPICS } from '../topics';
import { t } from '../i18n';

export function Setup({ room, state, onDone }: { room: Room; state: GameState; onDone: () => void }) {
  const { settings } = state;
  const set = (change: Partial<Settings>) => void room.configure(change);
  const toggle = (topic: string) => {
    const on = settings.categories.includes(topic);
    if (on && settings.categories.length === 1) return;
    set({ categories: on ? settings.categories.filter((t) => t !== topic) : [...settings.categories, topic] });
  };
  const others = state.players.filter((p) => p.id !== room.me);

  return (
    <Page className="setup" dock={<button className="dock-action" onClick={onDone}>{t('Done')}</button>}>
      <h1 className="heading">{t('Game setup')}</h1>
      <Choice label={t('Questions')} options={[5, 10, 15, 20].map((n) => ({ value: n, name: number(n) }))}
        value={settings.count} onPick={(count) => set({ count })} />
      <Choice label={t('Seconds to answer')} options={[15, 20, 24, 30].map((n) => ({ value: n, name: number(n) }))}
        value={settings.seconds} onPick={(seconds) => set({ seconds })} />
      <Choice label={t('Between questions')} options={[{ value: false, name: t('I press next') }, { value: true, name: t('Keep moving') }]}
        value={settings.auto} onPick={(auto) => set({ auto })} />
      <fieldset className="choice topics">
        <legend>{t('Topics')}</legend>
        <div>
          {Object.entries(TOPICS).map(([id, topic]) => (
            <button key={id} aria-pressed={settings.categories.includes(id)} onClick={() => toggle(id)}>
              <Icon name={topic.icon} />{t(topic.name)}
            </button>
          ))}
        </div>
      </fieldset>
      {others.length > 0 && (
        <section className="choice people">
          <h2>{t('Players')}</h2>
          <ul>
            {others.map((p) => (
              <li key={p.id}>
                <Icon name={p.creature} /><bdi>{p.name}</bdi>
                <button className="link" onClick={() => void room.remove(p.id)}>{t('Remove')}</button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Page>
  );
}

function Choice<T extends string | number | boolean>({ label, options, value, onPick }: {
  label: string; options: { value: T; name: string }[]; value: T; onPick: (value: T) => void;
}) {
  return (
    <fieldset className="choice">
      <legend>{label}</legend>
      <div>
        {options.map((o) => (
          <button key={o.name} aria-pressed={o.value === value} onClick={() => onPick(o.value)}>{o.name}</button>
        ))}
      </div>
    </fieldset>
  );
}
