// The builders in v1's layer order.
import { buildCar } from './build/car.js';
import { buildBuilding } from './build/building.js';
import type { LayerBuilder } from './build/context.js';
import { buildDoorGlow } from './build/doorglow.js';
import { buildFans } from './build/fans.js';
import { buildFixtures } from './build/fixtures.js';
import { buildFuture } from './build/future.js';
import { buildGates } from './build/gates.js';
import { buildGround } from './build/ground.js';
import { buildInterior } from './build/interior.js';
import { buildLights } from './build/lights.js';
import { buildPergola } from './build/pergola.js';
import { buildProps } from './build/props.js';
import { buildSite } from './build/site.js';
import { buildStudio } from './build/studio.js';
import { buildSurroundings } from './build/surroundings.js';
import { buildTrees } from './build/trees.js';
import { buildWinter } from './build/winter.js';
import type { LayerId } from './types.js';

export const BUILDERS: readonly (readonly [LayerId, LayerBuilder])[] = [
  ['ground', buildGround], ['site', buildSite], ['props', buildProps], ['trees', buildTrees], ['gates', buildGates],
  ['surroundings', buildSurroundings], ['pergola', buildPergola], ['building', buildBuilding], ['interior', buildInterior],
  ['fixtures', buildFixtures], ['lights', buildLights], ['future', buildFuture], ['winter', buildWinter], ['car', buildCar], ['fans', buildFans], ['doorglow', buildDoorGlow], ['studio', buildStudio],
];

/** What the studio stage builds: the house alone, then its base. */
export const STUDIO_LAYERS: readonly LayerId[] = ['pergola', 'building', 'interior', 'studio'];
