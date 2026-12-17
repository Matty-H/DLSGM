import { describe, expect, it } from 'vitest';
import { describeGameProblems } from '../../src/renderer/src/lib/gameProblems';
import type { GameProblemsReport } from '../../src/shared/ipc-types';

const report = (patch: Partial<GameProblemsReport> = {}): GameProblemsReport => ({
  noExecutable: [],
  fetchFailed: [],
  missingImages: [],
  brokenPatches: [],
  duplicates: [],
  ...patch
});

describe('describeGameProblems', () => {
  it('lists every problem of a game, and nothing for a healthy one', () => {
    const result = describeGameProblems(
      [{ id: 'RJ01000001', data: {} }, { id: 'RJ01000002', data: {} }],
      report({
        noExecutable: [{ gameId: 'RJ01000001', chosenMissing: null }],
        duplicates: [{ gameId: 'RJ01000001', roots: ['A', 'B'] }]
      })
    );
    expect(result.RJ01000001).toHaveLength(2);
    expect(result.RJ01000001[1]).toContain('A · B');
    expect(result.RJ01000002).toBeUndefined();
  });

  it('shows a failed fetch once, even before the check has answered', () => {
    const games = [{ id: 'RJ01000001', data: { fetchFailed: true, error: 'introuvable' } }];
    expect(describeGameProblems(games, null).RJ01000001).toHaveLength(1);
    const after = describeGameProblems(games, report({ fetchFailed: [{ gameId: 'RJ01000001', error: 'introuvable' }] }));
    expect(after.RJ01000001).toEqual([expect.stringContaining('introuvable')]);
  });
});
