import type { SyntheticBotDef } from './SyntheticBot';
import { SyntheticBot } from './SyntheticBot';

/** Four evaluation bots — justify the four FlowArchetype tunings. */
export const BOT_CATALOG: SyntheticBotDef[] = [
  {
    id: 'weak',
    label: 'Weak',
    archetype: 'learning',
    skill: 0.30,
    beta: 4.2,
    reactionMeanMs: 520,
    obsPerSec: 9,
    coinPerSec: 1.2,
    coinCollectFrac: 0.28,
  },
  {
    id: 'average',
    label: 'Average',
    archetype: 'casual',
    skill: 0.55,
    beta: 5.0,
    reactionMeanMs: 380,
    obsPerSec: 10,
    coinPerSec: 2,
    coinCollectFrac: 0.45,
  },
  {
    id: 'skilled',
    label: 'Skilled',
    archetype: 'skilled',
    skill: 0.75,
    beta: 5.8,
    reactionMeanMs: 280,
    obsPerSec: 11,
    coinPerSec: 2.5,
    coinCollectFrac: 0.62,
  },
  {
    id: 'expert',
    label: 'Expert',
    archetype: 'expert',
    skill: 0.92,
    beta: 6.5,
    reactionMeanMs: 200,
    obsPerSec: 12,
    coinPerSec: 3,
    coinCollectFrac: 0.82,
  },
];

export function allBots(): SyntheticBot[] {
  return BOT_CATALOG.map(d => new SyntheticBot(d));
}

export function botById(id: string): SyntheticBot | undefined {
  const d = BOT_CATALOG.find(b => b.id === id);
  return d ? new SyntheticBot(d) : undefined;
}
