import path from 'path';

/** Vrai si `child` est `parent` lui-même ou un chemin situé dessous. */
export function isInside(parent: string, child: string): boolean {
  const relative = path.relative(parent, child);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}
