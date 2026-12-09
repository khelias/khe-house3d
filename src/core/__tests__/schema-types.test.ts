import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { describe, expect, test } from 'vitest';
import type { SchemaHouseModel, SchemaOpening, SchemaRoof, SchemaWall } from '../generated/schema-types.js';
import type { HouseModel, Opening, Roof, Wall } from '../types.js';

const ROOT = new URL('../../../', import.meta.url);

// Compile-time checks (npm run typecheck): the hand-written types name the keys the schema names, for the model and its
// roofs, openings and walls (their value types differ on purpose: the roofs are a union by kind there, one open shape here).
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type AllRoofKeys<T> = T extends unknown ? keyof T : never;
export const modelKeys: Same<keyof HouseModel, keyof SchemaHouseModel> = true;
export const roofKeys: Same<AllRoofKeys<Roof>, keyof SchemaRoof> = true;
export const openingKeys: Same<keyof Opening, keyof SchemaOpening> = true;
export const wallKeys: Same<keyof Wall, keyof SchemaWall> = true;

describe('the generated schema types', () => {
  test('are what gen:types makes of the schema now', async () => {
    const gen = (await import(/* @vite-ignore */ pathToFileURL(new URL('scripts/gen-schema-types.mjs', ROOT).pathname).href)) as { generate: () => string };
    const file = readFileSync(new URL('../generated/schema-types.ts', import.meta.url), 'utf-8');
    expect(gen.generate() === file, 'schema-types.ts is stale: run npm run gen:types').toBe(true);
  });
});
