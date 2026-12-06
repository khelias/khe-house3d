// The styles' looks: what a style draws its surfaces, sky and light with. A layer asks ctx.look
// and branches only on look.lit, a lit surface against the simple style's wireframe and edges;
// which lit style it is stays here. createLook() runs once per mount, after createKit().
//
// A look: { id: 'simple' | 'real' | 'photo', lit, and when lit:
//   material(role, o?, surface?)  a new lit material for a surface by its kit name (kit.surface;
//                       surface when it is not the role's own, as the splashback's linen), with the
//                       role's own texture (the lawn's mottle, the road's asphalt, the paving's
//                       stones) unless o gives a map, and the role in its userData.role, which a
//                       band's copy keeps: Foto dresses the house's surfaces by it
//   light(alt)          the light at a sun altitude in degrees (sun.js realLight()'s shape)
//   start({ load, model, done, scene })?  after the first frame: load(file) -> Promise<texture>
//                       and model(file) -> Promise<glTF> from house3d/assets/, done() once each
//                       batch is applied; the promise it returns settles once all of it is
//                       (scene/photo.js)
//   sky({ alt, dir, scene, pmrem })?  per sun change in the garden, after the lights are set;
//                       true when the look drew its own sky, environment and fog; once true,
//                       true for the rest of the mount (the core drops its own environment)
//   crown(tree)?, hedge(hedge)?  dress a crown or a hedge (leaf cards), see scene/photo.js
//   model(kind, { group, scope, at, turn, fit, hide })?  a model in place of a layer's shapes
//                       once start() has it, the shapes hidden then; its materials are one per
//                       scope (default group), which a fade reaches as a whole (scene/photo.js MODELS)
//   bareCrown(tree)?    draw a tree's branches (in place of the trees layer's struts) and its
//                       twig cards (part 'twigs', shown while bare)
//   outsideScale?       how many times the ground layer's plane the ground past the lot reaches
//                       ('outside' is a material role like the lawn)
//   snow(amount)?       the ground's snow on the lawn, 0 to 1
//   bare?               true when winter strips the deciduous crowns
//   winter(on)?         the winter layer switched, for what else the look changes in winter
//   weather(kind)?      the core's setSky: 'clear', 'overcast', anything else the season's
//   ao?                 false when the look wants no contact shadows
//   carPaint(o)?        { body, glass }: the car's own materials (the car layer), with o's options
//   lawn({ group, model, frame, rand })?  dress the lot's lawn (Foto, high tier: grass tufts, scene/photo.js)
//   realLights, realLight(light)  the real-time light budget: realLights is true only for Foto at the
//                       high tier with the mount's lights option not 'glow'; realLight(light) returns
//                       the light, set to no shadow, decay 2 and intensity 0, while fewer than
//                       REAL_LIGHTS were handed out in this mount, else null; layers add only what it
//                       returns, and change only its intensity afterwards (ADR-001 point 4); the
//                       budget goes in build order, the pergola's lights before the future layer's
//   dispose()? }
// The studio stage is Päris's in every lit style: mount() asks for 'real' there.
const MAPS = { lawn: 'lawn', road: 'asphalt', paving: 'pavers', deck: 'deckBoards', tubWood: 'tubStaves' };

const REAL_LIGHTS = 8;

export function createLook(THREE, kit, id, { light, photo, quality, lights, tufts } = {}) {
  if (id !== 'real' && id !== 'photo') return { id: 'simple', lit: false, realLights: false, realLight: () => null };
  const real = {
    id: 'real', lit: true,
    material: (role, o = {}, surface = role) => {
      const m = kit.surface(surface, MAPS[role] && !('map' in o) ? { map: kit[MAPS[role]](), ...o } : o);
      m.userData.role = role;
      return m;
    },
    light
  };
  const isPhoto = id === 'photo' && photo;
  const look = isPhoto ? photo(THREE, kit, real, { quality, tufts }) : real;
  // the budget is counted here, once per mount
  let handed = 0;
  look.realLights = !!isPhoto && quality !== 'low' && lights !== 'glow';
  look.realLight = l => {
    if (!look.realLights || handed >= REAL_LIGHTS) return null;
    handed++;
    l.castShadow = false;
    l.decay = 2;
    l.intensity = 0;
    return l;
  };
  return look;
}
