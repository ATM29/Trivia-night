import shapes from './shapes.json';

// Shapes from Microsoft's Fluent Emoji High Contrast set (MIT licence).
export const shapeOf = (name: string) => (shapes as Record<string, string>)[name] ?? shapes.fish;

// Naturalistic dominant coat colours for the simple animal silhouettes.
export const CREATURE_COLOURS: Record<string, string> = {
  otter: '#806044', crab: '#D84A39', 'spouting-whale': '#536F81', duck: '#E2B83B',
  turtle: '#568349', penguin: '#313941', seal: '#89949B', 'tropical-fish': '#E27A45',
  jellyfish: '#C78DB5', frog: '#548B43', dolphin: '#63899D', lobster: '#C84536',
  shark: '#65737A', flamingo: '#E77B94', snail: '#A77D51', blowfish: '#D7A744',
  hippopotamus: '#897A82', squid: '#8D6D87', swan: '#CFD1D0', beaver: '#80583D',
  shrimp: '#DD8272', goose: '#D7D2C5', crocodile: '#4D7042', fish: '#648D64',
};
export const creatureColour = (name: string) => CREATURE_COLOURS[name];

export function Icon({ name, className }: { name: string; className?: string }) {
  return (
    <svg className={className} viewBox="0 0 32 32" fill="currentColor" aria-hidden="true"
      style={creatureColour(name) ? { color: creatureColour(name) } : undefined}
      dangerouslySetInnerHTML={{ __html: shapeOf(name) }} />
  );
}
