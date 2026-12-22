import shapes from './shapes.json';

// Shapes from Microsoft's Fluent Emoji High Contrast set (MIT licence).
export const shapeOf = (name: string) => (shapes as Record<string, string>)[name] ?? shapes.fish;

export function Icon({ name, className }: { name: string; className?: string }) {
  return (
    <svg className={className} viewBox="0 0 32 32" fill="currentColor" aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: shapeOf(name) }} />
  );
}
