// The standalone viewer page's script: mounts the model beside it (`model.json`, Foto's assets in `assets/`) on #house3d,
// with a theme and a roof switch and a way back to the home view. It is the entry of vite.viewer.config.ts; the runtime
// it exports stays usable by a page that imports the bundle as a module.
import { createViewer, type ThemeName, type Viewer } from './index.js';

export * from './index.js';

type Choice<T extends string> = readonly [T, string];
const THEMES: readonly Choice<ThemeName>[] = [['real', 'Päris'], ['photo', 'Foto']];
const MODES: readonly Choice<'roof' | 'open'>[] = [['roof', 'Katusega'], ['open', 'Katuseta']];

function segment<T extends string>(host: HTMLElement, choices: readonly Choice<T>[], current: T, pick: (v: T) => void): (v: T) => void {
  const buttons = choices.map(([value, label]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.addEventListener('click', () => pick(value));
    host.append(b);
    return [value, b] as const;
  });
  const show = (v: T): void => buttons.forEach(([value, b]) => b.setAttribute('aria-pressed', String(value === v)));
  show(current);
  return show;
}

async function main(): Promise<void> {
  const stage = document.getElementById('house3d');
  const hint = document.getElementById('hint');
  if (!stage) return;
  let model: unknown;
  try {
    const res = await fetch('model.json');
    if (!res.ok) throw new Error(`model.json: HTTP ${res.status}`);
    model = await res.json();
  } catch (e) {
    if (hint) hint.textContent = 'Vaadet ei saanud avada.';
    console.error(e);
    return;
  }
  const params = new URLSearchParams(location.search);
  let theme: ThemeName = params.get('theme') === 'photo' ? 'photo' : 'real';
  let mode: 'roof' | 'open' = 'roof';
  let viewer: Viewer | null = null;
  let token = 0;
  const showTheme = segment(document.getElementById('themes') as HTMLElement, THEMES, theme, (v) => void mount(v));
  const showMode = segment(document.getElementById('modes') as HTMLElement, MODES, mode, (v) => {
    mode = v;
    showMode(v);
    viewer?.setMode(v);
  });
  document.getElementById('reset')?.addEventListener('click', () => viewer?.reset());
  async function mount(next: ThemeName): Promise<void> {
    const mine = ++token;
    theme = next;
    showTheme(next);
    viewer?.dispose();
    viewer = null;
    try {
      const v = await createViewer(stage as HTMLElement, model as Parameters<typeof createViewer>[1], { theme: next, assets: 'assets/', ...(params.get('forcewebgl') === '1' && { forceWebGL: true }) });
      if (mine !== token) {
        v.dispose();
        return;
      }
      viewer = v;
      v.setMode(mode, true);
      if (hint) hint.textContent = '';
    } catch (e) {
      if (mine !== token) return;
      if (hint) hint.textContent = 'Vaadet ei saanud avada.';
      console.error(e);
    }
  }
  await mount(theme);
}

// only the standalone page (its <body data-house3d-page>) starts itself; a host page that imports the bundle calls createViewer
if (typeof document !== 'undefined' && document.body?.hasAttribute('data-house3d-page')) void main();
