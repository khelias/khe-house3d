// Which season a viewer draws: a fixed one, or by the date (v1's `seasonOn`: winter from 1 November to 31 March).
import type { Season } from '../compiler/index.js';
import { seasonOn } from '../core/index.js';

/** A season to show, or 'auto': winter from 1 November to 31 March by the local date, else summer. */
export type SeasonChoice = Season | 'auto';

/** The season a choice means at `now` (only 'auto' reads the date). */
export const seasonOf = (choice: SeasonChoice, now: Date = new Date()): Season => (choice === 'auto' ? (seasonOn(now) ? 'winter' : 'summer') : choice);
