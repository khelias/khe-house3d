// The procedural patterns of the lit classes, as node functions of the surface's UV.
import type { Finish } from '../../compiler/index.js';
import type { Pattern } from './types.js';
import { boardsPattern } from './boards.js';
import { deckBoards, tubStaves } from './deck.js';
import { lawn, road } from './noise.js';
import { roofPattern } from './roof.js';
import { pavers, planks, splash, wetTiles, wireMesh } from './tiles.js';
import { water } from './water.js';

export type { Pattern } from './types.js';

/**
 * The mean shade of a pattern, measured from the tile renders (linear light, pattern on over off). v1's textures
 * were drawn a little dark and darkened the model's colour by it; a pattern keeps the model's colour (AGENTS.md
 * rule 2), so its shade is divided by its mean.
 */
const MEAN: Partial<Record<string, number>> = { deck: 0.86, pavers: 0.884, planks: 0.93, tiles: 0.861, lawn: 0.913, road: 0.939, staves: 0.871 };

/** v1's octagon tub: its water's normalScale. */
const POOL_RIPPLE = 0.22;

const keepColour = (cls: string, p: Pattern | null): Pattern | null => {
  const mean = MEAN[cls];
  return p?.color && mean ? { ...p, color: p.color.div(mean) } : p;
};

/** The pattern of a material class under the model's finish, or null for a plain class. */
export function patternFor(cls: string, finish: Finish): Pattern | null {
  return keepColour(cls, pattern(cls, finish));
}

function pattern(cls: string, finish: Finish): Pattern | null {
  switch (cls) {
    case 'cladding': return finish.cladding.pattern === 'boards' ? boardsPattern(finish.cladding) : null;
    case 'roof': return roofPattern(finish.roof.pattern);
    case 'deck': return deckBoards();
    case 'staves': return tubStaves();
    case 'pavers': return pavers();
    case 'planks': return planks();
    case 'tiles': return wetTiles();
    case 'splash': return splash();
    case 'mesh': return wireMesh();
    case 'lawn': return lawn();
    case 'road': return road();
    case 'water': return water();
    case 'pool': return water(POOL_RIPPLE);
    default: return null;
  }
}
