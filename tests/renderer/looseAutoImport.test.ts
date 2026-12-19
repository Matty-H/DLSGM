import { describe, expect, it } from 'vitest';
import { autoImportCandidates } from '../../src/renderer/src/lib/looseAutoImport';
import type { LooseItem } from '../../src/shared/ipc-types';

const item = (name: string, gameId: string | null, kind: LooseItem['kind'] = 'folder'): LooseItem => ({ name, kind, gameId, searchName: name, altNames: [] });

describe('import d’office au rangement', () => {
  it('prend les éléments à l’ID connu qui ne sont pas installés, un par ID', () => {
    const listing = {
      libraryIds: ['RJ00000002'],
      items: [item('a', 'RJ00000001'), item('b', 'RJ00000002'), item('c', null), item('d.zip', 'RJ00000001', 'archive'), item('e', 'ST000440')]
    };
    expect(autoImportCandidates(listing).map(found => [found.item.name, found.gameId])).toEqual([
      ['a', 'RJ00000001'],
      ['e', 'ST000440']
    ]);
  });

  it('ne prend rien quand tout est installé ou sans ID', () => {
    expect(autoImportCandidates({ libraryIds: ['RJ00000001'], items: [item('a', 'RJ00000001'), item('b', null)] })).toEqual([]);
  });
});
