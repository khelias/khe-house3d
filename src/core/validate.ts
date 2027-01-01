// Validates a house model: the JSON Schema (precompiled, no runtime dependency) for the shape of
// every field, then the cross-field rules a schema cannot say. The rules were ported from the Python
// validator (scripts/house3d_model.py until 0.2.0), whose verdicts on mutated houses the mutation test
// keeps frozen. What a kind needs or may not carry (a window's sill, a gate's slide or opens, a
// wall fixture's face, a PV item's fields, a fitted item's along and fronts and so on) is if/then
// rules in the schema; the geometric ones are in geometry-rules.ts, opening-rules.ts and
// storey-rules.ts, which list them, and src/cli/__tests__/validate-mutations.test.ts lists where the
// two disagree on its sample, with why. Not ported and not hit by it: an open door's hinge and swing,
// and the order of pane bars.
import schemaValidator from './generated/schema-validator.js';
import { geometryRules } from './geometry-rules.js';
import { openingRules } from './opening-rules.js';
import { storeyRules, storeysPy } from './storey-rules.js';
import { mergeLayers, REQUIRED } from './markdown.js';
import { ROOF_GAP, roofHeightAt } from './roofs.js';
import type { Layers, Roof } from './types.js';
import { LAYER_NAMES } from './types.js';
import { isObj, isRect, list } from './rule-util.js';
import type { Obj } from './rule-util.js';
import { isNum, isPoint } from './util.js';

export interface Problem {
  /** 'schema' for a shape the schema refuses, 'semantic' for a cross-field rule. */
  source: 'schema' | 'semantic';
  /** A JSON pointer into the merged model, '' for the model itself. */
  path: string;
  message: string;
}


/** A merged model against the schema and the cross-field rules; no problems means usable. */
export function validateModel(model: unknown): Problem[] {
  const out: Problem[] = [];
  if (!schemaValidator(model)) {
    for (const e of schemaValidator.errors ?? []) {
      // an if/else only repeats what its failing branch already says
      if (e.keyword === 'if') continue;
      out.push({ source: 'schema', path: e.instancePath, message: `${e.message ?? e.keyword}${e.params && 'additionalProperty' in e.params ? ` (${String(e.params.additionalProperty)})` : ''}` });
    }
  }
  if (isObj(model)) semantic(model, (path, message) => out.push({ source: 'semantic', path, message }));
  return out;
}

/** The layers of a parsed file: every required layer present and an object, then the merged model validated. */
export function validateLayers(layers: Layers): Problem[] {
  const out: Problem[] = [];
  for (const name of LAYER_NAMES) {
    const layer: unknown = layers[name];
    if (layer === undefined) {
      if (REQUIRED.includes(name)) out.push({ source: 'semantic', path: '', message: `layer ${name} is missing` });
    } else if (!isObj(layer)) out.push({ source: 'semantic', path: '', message: `layer ${name} is not a JSON object` });
  }
  if (out.length) return out;
  let merged: Obj;
  try {
    merged = mergeLayers(layers, LAYER_NAMES);
  } catch (e) {
    return [{ source: 'semantic', path: '', message: (e as Error).message }];
  }
  const problems = validateModel(merged);
  const surroundings = layers.surroundings;
  if (isObj(surroundings) && !(Object.keys(surroundings).length === 1 && Object.hasOwn(surroundings, 'surroundings'))) {
    const held = Object.keys(surroundings).sort().map((k) => `'${k}'`).join(', ');
    problems.push({ source: 'semantic', path: '', message: `layer surroundings: holds [${held}], only the key surroundings belongs there` });
  }
  return problems;
}

function semantic(model: Obj, bad: (path: string, message: string) => void): void {
  const roofs = isObj(model.roofs) ? model.roofs : {};
  const levels = Array.isArray(model.levels) ? model.levels : [0];
  const ascending = levels.length > 0 && levels.every(isNum) && levels.includes(0) && levels.every((v, i) => i === 0 || (levels[i - 1] as number) < v);
  if (!ascending) bad('/levels', `levels ${JSON.stringify(levels)} must be ascending floor heights holding 0`);
  const n = ascending ? levels.length : 1;
  const ground = ascending ? levels.indexOf(0) : 0;

  if (model.ceilings !== undefined && ascending) {
    const cs = model.ceilings;
    if (Array.isArray(cs) && cs.length !== n) bad('/ceilings', `ceilings must be one number per level (${n})`);
    else if (Array.isArray(cs) && isNum(model.ceiling) && isNum(cs[ground]) && Math.abs(cs[ground] - model.ceiling) > 1e-6) {
      bad('/ceilings', `ceilings[${ground}] is not ceiling ${model.ceiling}`);
    }
  }

  const levelOk = (path: string, item: Obj) => {
    const lv = item.level ?? ground;
    if (!(Number.isInteger(lv) && (lv as number) >= 0 && (lv as number) < n)) bad(path, `level ${JSON.stringify(lv)} is not an index into levels (0..${n - 1})`);
  };
  const unique = (where: string, ids: unknown[]) => {
    const seen = new Set<unknown>();
    for (const id of ids) {
      if (typeof id !== 'string') continue; // a missing or non-string id is the schema's to report
      if (seen.has(id)) bad(`/${where}`, `id ${JSON.stringify(id)} is not unique`);
      seen.add(id);
    }
  };
  const rect = (path: string, v: unknown) => {
    if (v !== undefined && !isRect(v)) bad(path, `rect ${JSON.stringify(v)} is not [x0, z0, x1, z1] with x0 < x1 and z0 < z1`);
  };

  const heightAt = (id: string, x: number, z: number): number | null => {
    try {
      const h = roofHeightAt(roofs[id] as Roof, x, z);
      return Number.isFinite(h) ? h : null;
    } catch {
      return null;
    }
  };
  const floors: number[] = ascending ? levels : [0];
  const storeys = storeysPy(model, floors).list;
  for (const [id, roof] of Object.entries(roofs)) {
    if (isObj(roof)) list(roof.rects).forEach((q, i) => rect(`/roofs/${id}/rects/${i}`, q));
  }
  list(model.roof_steps).forEach((s, i) => {
    if (!isObj(s)) return;
    for (const k of ['top', 'bot']) if (typeof s[k] !== 'string' || !(s[k] in roofs)) bad(`/roof_steps/${i}/${k}`, `${k} ${JSON.stringify(s[k])} is not a roof`);
  });

  list(model.chimneys).forEach((c, i) => {
    if (!isObj(c)) return;
    rect(`/chimneys/${i}/rect`, c.rect);
    levelOk(`/chimneys/${i}/level`, c);
  });
  unique('chimneys', list(model.chimneys).map((c) => (isObj(c) ? c.id : undefined)));

  list(model.walls).forEach((w, i) => {
    if (!isObj(w) || !isPoint(w.a) || !isPoint(w.b)) return;
    levelOk(`/walls/${i}/level`, w);
    if (typeof w.top === 'string' && !(w.top in roofs)) bad(`/walls/${i}/top`, `top ${JSON.stringify(w.top)} is not a roof`);
    const lv = (w.level ?? ground) as number;
    // under a roof the wall is drawn ROOF_GAP below it (frame.ts)
    const topAt = (x: number, z: number): number | null => {
      if (isNum(w.top)) return w.top;
      const h = typeof w.top === 'string' && Object.hasOwn(roofs, w.top) ? heightAt(w.top, x, z) : null;
      return h === null ? null : h - ROOF_GAP;
    };
    // as the compiler's cutOf() (build/context.ts): the wall's own cut, else its storey's where it runs up to a roof or above it
    const cut = isNum(w.cut) ? w.cut : (storeys[lv]?.cut ?? 0);
    openingRules(`/walls/${i}`, w, w.a, w.b, floors[lv] ?? 0, topAt, cut, bad);
  });

  list(model.furniture).forEach((f, i) => {
    if (!isObj(f)) return;
    rect(`/furniture/${i}/rect`, f.rect);
    levelOk(`/furniture/${i}/level`, f);
  });
  list(model.fixtures).forEach((f, i) => isObj(f) && levelOk(`/fixtures/${i}/level`, f));
  unique('fixtures', list(model.fixtures).map((f) => (isObj(f) ? f.id : undefined)));

  list(model.rooms).forEach((r, i) => {
    if (!isObj(r)) return;
    levelOk(`/rooms/${i}/level`, r);
    list(r.rects).forEach((q, j) => rect(`/rooms/${i}/rects/${j}`, q));
  });
  unique('rooms', list(model.rooms).map((r) => (isObj(r) ? r.id : undefined)));
  unique('devices', list(model.devices).map((d) => (isObj(d) ? d.entity : undefined)));
  const fixtureIds = new Set(list(model.fixtures).map((f) => (isObj(f) ? f.id : undefined)));
  list(model.devices).forEach((d, i) => {
    if (isObj(d) && typeof d.fixture === 'string' && d.type === 'light' && !fixtureIds.has(d.fixture)) bad(`/devices/${i}/fixture`, `fixture ${JSON.stringify(d.fixture)} is not a fixture`);
  });
  const future = isObj(model.future) ? model.future : {};
  unique('future/items', list(future.items).map((it) => (isObj(it) ? it.id : undefined)));
  const showcase = isObj(model.showcase) ? model.showcase : {};
  unique('showcase/features', list(showcase.features).map((f) => (isObj(f) ? f.id : undefined)));
  if (isObj(showcase.level_names)) {
    for (const k of Object.keys(showcase.level_names)) {
      if (!(/^\d+$/.test(k) && Number(k) < n)) bad(`/showcase/level_names/${k}`, `${JSON.stringify(k)} is not a level index (0..${n - 1})`);
    }
  }

  geometryRules(model, { floors, ground, roofs, roofHeight: heightAt }, bad);
  storeyRules(model, { floors, roofs, roofHeight: heightAt }, bad);
}
