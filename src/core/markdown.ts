// Reads a house model from Markdown: the fenced `json house3d:<layer>` blocks, merged as
// scripts/house3d_model.py's read_layers(), merge(), card_model() and with_room_names() do.
import type { HouseModel, LayerName, Layers } from './types.js';
import { LAYER_NAMES } from './types.js';

export const REQUIRED: readonly LayerName[] = ['geometry', 'rooms', 'private', 'showcase'];
/** What a public output may carry. */
export const PUBLIC: readonly LayerName[] = ['geometry', 'rooms', 'showcase'];
/** The Home Assistant card's model: no showcase. */
export const HA: readonly LayerName[] = ['geometry', 'rooms', 'private', 'surroundings'];
/** Every layer, the optional surroundings only when the file has it (`--layers all`). */
export const ALL = 'all';

const BLOCK = /^```json house3d:(\w+)[ \t]*\n([\s\S]*?)^```[ \t]*$/gm;

type JsonObject = Record<string, unknown>;

/** The layers of a Markdown text, by name; throws when a layer appears twice or a block is not JSON. */
export function parseLayers(text: string): Layers {
  const layers: Record<string, JsonObject> = Object.create(null) as Record<string, JsonObject>;
  // Python reads text-mode, so CRLF files parse there; normalise the same way
  for (const [, name, body] of text.replace(/\r\n?/g, '\n').matchAll(BLOCK)) {
    if (name === undefined || body === undefined) continue;
    if (Object.hasOwn(layers, name)) throw new Error(`layer ${name} appears twice`);
    layers[name] = JSON.parse(body) as JsonObject;
  }
  return layers;
}

/** A plain union of the named layers' keys; throws when a key is in more than one. */
export function mergeLayers(layers: Layers, names: readonly LayerName[]): JsonObject {
  const out: JsonObject = {};
  for (const name of names) {
    for (const [key, value] of Object.entries(Object.hasOwn(layers, name) ? (layers[name] ?? {}) : {})) {
      if (Object.hasOwn(out, key)) throw new Error(`key ${key} is in more than one layer`);
      out[key] = value;
    }
  }
  return out;
}

/** The layers `selection` names: a list, or ALL for the required ones and the optional ones present. */
export function selectLayers(layers: Layers, selection: readonly LayerName[] | typeof ALL): LayerName[] {
  if (selection !== ALL) return [...selection];
  return LAYER_NAMES.filter((n) => REQUIRED.includes(n) || Object.hasOwn(layers, n));
}

/** A merged model that includes the private layer, the family room names in place of the neutral ones. */
export function withRoomNames(model: JsonObject): JsonObject {
  const { room_names: rawNames, ...rest } = model;
  const names = (rawNames ?? {}) as Record<string, string>;
  const rooms = rest.rooms as { id: string; name: string }[] | undefined;
  if (rooms === undefined) throw new Error('rooms is missing');
  return { ...rest, rooms: rooms.map((r) => ({ ...r, name: (Object.hasOwn(names, r.id) ? names[r.id] : undefined) ?? r.name })) };
}

/** The HA card's model from parsed layers: the HA layers merged, the family room names in. */
export function cardModel(layers: Layers): JsonObject {
  return withRoomNames(mergeLayers(layers, HA));
}

/** A model from Markdown text, the layers `selection` names merged (default every layer). */
export function loadModel(text: string, selection: readonly LayerName[] | typeof ALL = ALL): HouseModel {
  const layers = parseLayers(text);
  const names = selectLayers(layers, selection);
  const missing = names.filter((n) => !Object.hasOwn(layers, n));
  if (missing.length) throw new Error(`layer(s) not in the file: ${missing.join(', ')}`);
  return mergeLayers(layers, names) as unknown as HouseModel;
}
