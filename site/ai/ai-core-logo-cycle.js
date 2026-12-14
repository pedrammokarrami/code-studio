import { Spring } from './springs.js';
import {
  LOGO_KINDS,
  LOGO_LABELS,
  createLogoArt,
  drawLogo,
  fillTargets,
  disposeLogoArt,
} from './logo-art.js';

/*
 * Aigameria — the core's mark.
 *
 * The core no longer shows one company after another by itself: it stays its own
 * body of light until a game is detected. When one is, this shows that game's
 * company mark once and holds it, and the host page can take it down again.
 *
 * The gallery this replaces was `logo-cycle.js`; its own interface is kept, so
 * `main.js` is unchanged, and `window.AigameriaLogo` is added for the page.
 */

const smooth = (edge0, edge1, x) => {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

// The game names a question may use, and the mark of the company behind it. The
// longest match wins, so "call of duty warzone" is not read as another game.
const GAME_MARKS = [
  ['call of duty warzone', 'activision'],
  ['call of duty', 'activision'],
  ['modern warfare', 'activision'],
  ['overwatch', 'activision'],
  ['hearthstone', 'activision'],
  ['counter-strike', 'steam'],
  ['cs2', 'steam'],
  ['cs:go', 'steam'],
  ['csgo', 'steam'],
  ['dota', 'steam'],
  ['half-life', 'steam'],
  ['portal', 'steam'],
  ['valorant', 'riot'],
  ['league of legends', 'riot'],
  ['teamfight tactics', 'riot'],
  ['arcane', 'riot'],
  ['fortnite', 'epic'],
  ['rocket league', 'epic'],
  ['unreal', 'epic'],
  ['fall guys', 'epic'],
  ['ea sports fc', 'ea'],
  ['fc 26', 'ea'],
  ['fc 27', 'ea'],
  ['fc 25', 'ea'],
  ['fifa', 'ea'],
  ['apex legends', 'ea'],
  ['battlefield', 'ea'],
  ['nba 2k', '2k'],
  ['wwe 2k', '2k'],
  ['gta', 'rockstar'],
  ['grand theft auto', 'rockstar'],
  ['red dead', 'rockstar'],
  ['minecraft', 'xbox'],
  ['halo', 'xbox'],
  ['forza', 'xbox'],
  ['gears of war', 'xbox'],
  ['mario', 'nintendo'],
  ['zelda', 'nintendo'],
  ['pokemon', 'nintendo'],
  ['pokémon', 'nintendo'],
  ['animal crossing', 'nintendo'],
  ['god of war', 'playstation'],
  ['uncharted', 'playstation'],
  ['the last of us', 'playstation'],
  ['horizon', 'playstation'],
  ['gran turismo', 'playstation'],
  ['bloodborne', 'playstation'],
  ['ghost of tsushima', 'playstation'],
  ['assassin', 'ubisoft'],
  ['far cry', 'ubisoft'],
  ['rainbow six', 'ubisoft'],
  ['the division', 'ubisoft'],
  ['watch dogs', 'ubisoft'],
  ['roblox', 'roblox'],
  ['final fantasy', 'squareenix'],
  ['kingdom hearts', 'squareenix'],
  ['sonic', 'sega'],
  ['persona', 'sega'],
  ['yakuza', 'sega'],
  ['football manager', 'sega'],
  ['efootball', 'konami'],
  ['pes', 'konami'],
  ['metal gear', 'konami'],
  ['silent hill', 'konami'],
  ['cyberpunk', 'gog'],
  ['the witcher', 'gog'],
  ['baldur', 'gog'],
  ['unity', 'unity'],
  ['godot', 'godot'],
  ['itch.io', 'itch'],
  ['indie', 'itch'],
];

/** The mark of the company behind a game, or '' when nothing is known. */
export function markFor(game) {
  const text = String(game || '').toLowerCase().trim();
  if (!text) return '';
  const sorted = [...GAME_MARKS].sort((a, b) => b[0].length - a[0].length);
  for (const [name, mark] of sorted) {
    if (text.includes(name) && LOGO_KINDS.includes(mark)) return mark;
  }
  return '';
}

export class LogoCycle {
  constructor({ scene, particles, onChange = null }) {
    this.scene = scene;
    this.particles = particles;
    this.onChange = onChange;
    this.art = createLogoArt(384);
    this.spring = new Spring(0, { stiffness: 130, damping: 21 });
    this.cut = new Spring(0, { stiffness: 150, damping: 23 });
    this.phase = 'rest';
    this.index = -1;
    this.mark = '';

    scene.uniforms.uLogoMask.value = this.art.sharpTexture;
    scene.uniforms.uLogoBlur.value = this.art.blurTexture;
    this.writeUniforms(0, 0);
  }

  // The mark is up only while a game is being talked about.
  get isOn() {
    return this.phase !== 'rest';
  }

  get label() {
    return this.index >= 0 ? LOGO_LABELS[this.index] : '';
  }

  // The host page asks for the mark of the game it detected.
  showGame(game) {
    const kind = markFor(game);
    const index = LOGO_KINDS.indexOf(kind);
    if (!kind || index < 0) {
      this.hideMark();
      return false;
    }
    if (this.index === index && this.phase !== 'rest') return true;
    this.index = index;
    this.mark = kind;
    drawLogo(this.art, kind);
    this.particles.setLogoTargets(fillTargets(this.art.sharp, this.particles.count));
    this.scene.setLogoMode(true);
    this.phase = 'show';
    this.onChange?.(LOGO_LABELS[index]);
    return true;
  }

  hideMark() {
    if (this.index < 0) {
      this.phase = 'rest';
      return;
    }
    this.phase = 'hide';
  }

  // The core keeps its own shape while it has something else to do.
  hold() {
    this.phase = 'rest';
    this.writeUniforms(0, 0);
    this.scene.setLogoMode(false);
    this.index = -1;
    this.onChange?.(null);
  }

  update(dt) {
    if (this.phase === 'hide' && this.cut.value < 0.03) {
      this.phase = 'rest';
      this.index = -1;
      this.scene.setLogoMode(false);
      this.onChange?.(null);
    }
    const showing = this.phase === 'show';
    const logo = this.spring.step(dt, showing ? 1 : 0);
    const cut = this.cut.step(dt, showing ? 1 : 0);
    this.writeUniforms(logo, cut);
    return logo;
  }

  writeUniforms(logo, cut = 1) {
    const u = this.scene.uniforms;
    u.uLogo.value = logo;
    u.uFlat.value = smooth(0, 0.7, logo);
    u.uLogoCut.value = smooth(0.7, 1, logo) * cut;
  }

  dispose() {
    disposeLogoArt(this.art);
  }
}

// The page's own handle: the game it detected, or nothing.
if (typeof window !== 'undefined') {
  window.AigameriaLogo = {
    marks: LOGO_KINDS,
    labels: LOGO_LABELS,
    markFor,
    instance: null,
    showGame(game) {
      return this.instance?.showGame(game) ?? false;
    },
    hideMark() {
      this.instance?.hideMark();
    },
  };
}
