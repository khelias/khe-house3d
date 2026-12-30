// Themes and scene assembly on three's node materials (three/webgpu, three/tsl).
export { RISE, assembleScene, themeStats, type AssembledScene, type ThemeStats } from './assemble.js';
export { SimpleTheme } from './simple.js';
export { PICK_LAYER, newFade, type ExtraMesh, type Fade, type PropModel, type PropPart, type Theme } from './theme.js';
export { LED_DAY_LEVEL, LitTheme, MAX_DRIVERS, MAX_ROOMS } from './lit.js';
export { RealTheme } from './real.js';
export { LIT_CLASSES, LIT_CLASS_OF, litClassOf } from './classes.js';
export { PROP_KINDS, PhotoTheme, type SkyName } from './photo/index.js';
export { sprite } from './tsl/util.js';
export { DOOR_RED } from './finishes.js';
export { BakedTheme, type BakedLoad, type BakedSource } from './baked/index.js';
