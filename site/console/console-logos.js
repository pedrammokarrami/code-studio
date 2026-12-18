// Console identity: an original mark and wordmark for every console the
// catalog registers, drawn here from the console's own maker, family, year
// and badge. No official logo file is copied; the shapes are this page's.

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function esc(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (character) => ESCAPES[character]);
}

function hashOf(value) {
  let hash = 11;
  const text = String(value == null ? '' : value);
  for (let i = 0; i < text.length; i += 1) hash = (hash * 33 + text.charCodeAt(i)) % 100003;
  return hash;
}

function shortBadge(entry) {
  const raw = String((entry && (entry.badge || entry.label)) || '').trim();
  if (!raw) return '';
  const compact = raw.replace(/\s+/g, '');
  if (compact.length <= 6) return compact;
  const digits = raw.match(/\d+/g);
  if (digits && digits.length) return digits.join('/').slice(0, 6);
  return compact.slice(0, 5).toUpperCase();
}

function markHead(entry) {
  const accent = esc((entry && entry.accent) || '#8fdcff');
  const family = String((entry && entry.family) || 'other');
  return { accent, family };
}

// One mark per console family, each with the console's own badge inside.
export function consoleMark(entry) {
  const { accent, family } = markHead(entry);
  const badge = esc(shortBadge(entry));
  const label = esc((entry && (entry.label || entry.name)) || 'Console');
  const common = `viewBox="0 0 64 64" width="48" height="48" role="img" aria-label="${esc((entry && entry.name) || 'Console')} mark"`;
  const badgeText = badge
    ? `<text x="32" y="39" text-anchor="middle" font-family="system-ui,-apple-system,'Segoe UI',sans-serif" font-size="${badge.length > 3 ? 12 : 16}" font-weight="800" fill="currentColor">${badge}</text>`
    : `<text x="32" y="39" text-anchor="middle" font-family="system-ui,-apple-system,'Segoe UI',sans-serif" font-size="12" font-weight="800" fill="currentColor">${label.slice(0, 2).toUpperCase()}</text>`;

  if (family === 'playstation') {
    return `<svg ${common} style="color:${accent}">
      <rect x="3" y="3" width="58" height="58" rx="16" fill="currentColor" opacity=".14"/>
      <g fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
        <path d="M32 8 L39 20 H25 Z"/>
        <circle cx="16" cy="24" r="5"/>
        <path d="M47 19 L57 29 M57 19 L47 29"/>
        <rect x="41" y="34" width="12" height="12" rx="1.5"/>
      </g>
      ${badgeText}
    </svg>`;
  }
  if (family === 'sony-handheld') {
    return `<svg ${common} style="color:${accent}">
      <rect x="3" y="3" width="58" height="58" rx="16" fill="currentColor" opacity=".14"/>
      <rect x="12" y="18" width="40" height="28" rx="10" fill="none" stroke="currentColor" stroke-width="3"/>
      <rect x="23" y="23" width="18" height="16" rx="2" fill="currentColor" opacity=".38"/>
      <circle cx="16.5" cy="32" r="2.2" fill="currentColor"/>
      <circle cx="47.5" cy="28" r="2.2" fill="currentColor"/>
      <circle cx="47.5" cy="36" r="2.2" fill="currentColor"/>
      <text x="32" y="57" text-anchor="middle" font-family="system-ui,sans-serif" font-size="9" font-weight="800" fill="currentColor">${label.slice(0, 8).toUpperCase()}</text>
    </svg>`;
  }
  if (family === 'nintendo' || family === 'nintendo-handheld') {
    const id = String((entry && entry.id) || '');
    if (id === 'switch' || id === 'switch2') {
      return `<svg ${common} style="color:${accent}">
        <rect x="3" y="3" width="58" height="58" rx="16" fill="currentColor" opacity=".14"/>
        <rect x="11" y="14" width="19" height="36" rx="9" fill="currentColor" opacity=".32"/>
        <rect x="34" y="14" width="19" height="36" rx="9" fill="currentColor" opacity=".62"/>
        <circle cx="20.5" cy="26" r="3" fill="currentColor"/>
        <circle cx="43.5" cy="38" r="3" fill="currentColor"/>
        ${badgeText}
      </svg>`;
    }
    if (family === 'nintendo-handheld') {
      return `<svg ${common} style="color:${accent}">
        <rect x="3" y="3" width="58" height="58" rx="16" fill="currentColor" opacity=".14"/>
        <rect x="20" y="9" width="24" height="46" rx="7" fill="none" stroke="currentColor" stroke-width="3"/>
        <rect x="25" y="15" width="14" height="12" rx="1.5" fill="currentColor" opacity=".45"/>
        <circle cx="28" cy="39" r="3" fill="currentColor"/>
        <circle cx="36" cy="46" r="2.4" fill="currentColor"/>
        <circle cx="36" cy="39" r="2.4" fill="currentColor"/>
        <circle cx="28" cy="46" r="2.4" fill="currentColor"/>
      </svg>`;
    }
    if (id === 'n64' || id === 'gamecube') {
      return `<svg ${common} style="color:${accent}">
        <rect x="3" y="3" width="58" height="58" rx="16" fill="currentColor" opacity=".14"/>
        <path d="M14 22 L32 13 L50 22 V42 L32 51 L14 42 Z" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/>
        <path d="M14 22 L32 31 L50 22 M32 31 V51" fill="none" stroke="currentColor" stroke-width="2.4" opacity=".75"/>
        ${badgeText}
      </svg>`;
    }
    return `<svg ${common} style="color:${accent}">
      <rect x="3" y="3" width="58" height="58" rx="16" fill="currentColor" opacity=".14"/>
      <rect x="8" y="23" width="48" height="20" rx="9" fill="none" stroke="currentColor" stroke-width="3"/>
      <path d="M18 29 V37 M14 33 H22" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>
      <circle cx="43" cy="30" r="2.4" fill="currentColor"/>
      <circle cx="49" cy="36" r="2.4" fill="currentColor"/>
      <text x="32" y="16" text-anchor="middle" font-family="system-ui,sans-serif" font-size="9" font-weight="800" fill="currentColor">${label.slice(0, 12).toUpperCase()}</text>
    </svg>`;
  }
  if (family === 'xbox') {
    return `<svg ${common} style="color:${accent}">
      <rect x="3" y="3" width="58" height="58" rx="16" fill="currentColor" opacity=".14"/>
      <circle cx="32" cy="30" r="20" fill="none" stroke="currentColor" stroke-width="3"/>
      <path d="M19 15 C27 23 27 37 19 45 M45 15 C37 23 37 37 45 45" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>
      <text x="32" y="58" text-anchor="middle" font-family="system-ui,sans-serif" font-size="9" font-weight="800" fill="currentColor">${badge || label.slice(0, 8).toUpperCase()}</text>
    </svg>`;
  }
  if (family === 'sega') {
    return `<svg ${common} style="color:${accent}">
      <rect x="3" y="3" width="58" height="58" rx="16" fill="currentColor" opacity=".14"/>
      <circle cx="32" cy="30" r="18" fill="none" stroke="currentColor" stroke-width="3"/>
      <path d="M21 22 L33 30 L21 38 M36 22 L48 30 L36 38" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
      <text x="32" y="58" text-anchor="middle" font-family="system-ui,sans-serif" font-size="9" font-weight="800" fill="currentColor">${label.slice(0, 8).toUpperCase()}</text>
    </svg>`;
  }
  if (family === 'atari') {
    return `<svg ${common} style="color:${accent}">
      <rect x="3" y="3" width="58" height="58" rx="16" fill="currentColor" opacity=".14"/>
      <rect x="17" y="12" width="30" height="40" rx="4" fill="none" stroke="currentColor" stroke-width="3"/>
      <path d="M23 28 C26 22 38 22 41 28 M25 34 C28 30 36 30 39 34 M28 40 C30 38 34 38 36 40" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>
      <text x="32" y="57" text-anchor="middle" font-family="system-ui,sans-serif" font-size="9" font-weight="800" fill="currentColor">${badge || label.slice(0, 8).toUpperCase()}</text>
    </svg>`;
  }
  if (family === 'steam' || family === 'steam-deck' || family === 'pc') {
    return `<svg ${common} style="color:${accent}">
      <rect x="3" y="3" width="58" height="58" rx="16" fill="currentColor" opacity=".14"/>
      <circle cx="32" cy="30" r="18" fill="none" stroke="currentColor" stroke-width="3"/>
      <circle cx="32" cy="30" r="5" fill="currentColor"/>
      <path d="M32 12 V25 M32 35 V48 M15 30 H27 M37 30 H49" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>
      <text x="32" y="57" text-anchor="middle" font-family="system-ui,sans-serif" font-size="9" font-weight="800" fill="currentColor">${label.slice(0, 8).toUpperCase()}</text>
    </svg>`;
  }
  const initials = String(label).replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase() || 'A';
  return `<svg ${common} style="color:${accent}">
    <rect x="3" y="3" width="58" height="58" rx="16" fill="currentColor" opacity=".14"/>
    <rect x="14" y="14" width="36" height="30" rx="4" fill="none" stroke="currentColor" stroke-width="3"/>
    <path d="M22 50 H42 M32 44 V50" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>
    <text x="32" y="35" text-anchor="middle" font-family="system-ui,sans-serif" font-size="15" font-weight="800" fill="currentColor">${initials}</text>
  </svg>`;
}

export function consoleWordmark(entry) {
  const wordmark = esc((entry && entry.wordmark) || (entry && entry.name) || 'Console');
  const badge = esc((entry && entry.badge) || '');
  return `<span class="cs-logo-mark">${consoleMark(entry)}</span>
    <span class="cs-logo-text"><span class="cs-logo-wordmark">${wordmark}</span>${badge ? `<span class="cs-logo-badge">${badge}</span>` : ''}</span>`;
}

export function consoleBannerStyle(entry) {
  const accent = String((entry && entry.accent) || '#5c8dff');
  const seed = hashOf((entry && entry.id) || 'console');
  const hue = seed % 360;
  return `--accent:${esc(accent)};--banner-hue:${hue};`;
}

// A generated cover for a game with no artwork in the archive. The colours
// and motif come from the game's own id and genre; the title is real text on
// the card, so the cover never claims to be official artwork.
export function coverStyle(game, entry) {
  const accent = String((entry && entry.accent) || '#5c8dff');
  const seed = hashOf(`${(entry && entry.id) || ''}:${(game && game.id) || ''}`);
  const hue = seed % 360;
  const genre = String((game && (game.genre || (game.genres || [])[0])) || '').toLowerCase();
  let motif = 'horizon';
  if (/shoot|action|fighting|battle/.test(genre)) motif = 'shards';
  else if (/rac|sport|driv|flight/.test(genre)) motif = 'grid';
  else if (/rol|adventure|rpg|story/.test(genre)) motif = 'ridge';
  else if (/puzz|maze|card|board/.test(genre)) motif = 'rings';
  else if (/strat|moba|tower|sim/.test(genre)) motif = 'orbit';
  return {
    style: `--c1:hsl(${hue} 58% 9%);--c2:${esc(accent)};--c3:hsl(${(hue + 46) % 360} 88% 78%);`,
    motif,
  };
}
