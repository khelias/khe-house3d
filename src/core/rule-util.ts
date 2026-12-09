// Loose-input helpers of the cross-field rules (validate, geometry-rules, storey-rules), which read
// a model the schema has not vouched for yet. Not part of the package's public API.
import type { Rect2D } from './types.js';
import { isPoint } from './util.js';

export type Obj = Record<string, unknown>;

export const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
export const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
/** A plan rect [x0, z0, x1, z1] with x0 < x1 and z0 < z1. */
export const isRect = (v: unknown): v is Rect2D => isPoint(v, 4) && (v[0] ?? 0) < (v[2] ?? 0) && (v[1] ?? 0) < (v[3] ?? 0);
