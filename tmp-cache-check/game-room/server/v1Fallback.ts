import type { Express, Request, Response } from 'express';

const VIDEO_CACHE_TTL_SECONDS = 3600; // 1 hour
const GTV = 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample';

interface LocalizedMap {
  en: string;
  fa: string;
}

interface FallbackGame {
  id: string;
  name: LocalizedMap;
  shortName: string;
  category: string;
  accentHex: string;
  ambientRgb: { r: number; g: number; b: number };
  allowedStageModes: string[];
  tagline: LocalizedMap;
  styleKey: string;
  glbUrl: string;
  voiceName: string;
  personaTone: string;
}

interface FallbackSkill {
  id: string;
  gameId: string;
  category: string;
  boardPos: { x: number; y: number };
  connectedTo: string[];
  code: string;
  title: LocalizedMap;
  subtitle: LocalizedMap;
  difficulty: LocalizedMap;
  durationSec: number;
  summary: LocalizedMap;
  coachingSteps: Array<{
    id: string;
    cueTime: string;
    title: LocalizedMap;
    detail: LocalizedMap;
    inputHint: string;
  }>;
  quickPrompts: LocalizedMap[];
  symbolSequence?: string[];
  voiceExplanation?: LocalizedMap;
  videoUrl: string;
  chapters: Array<{ timeSec: number; label: LocalizedMap; overlayNote: LocalizedMap }>;
  stageCommand: Record<string, unknown> | null;
  controllerSequences: Record<string, Record<string, unknown>>;
}

const GAMES: FallbackGame[] = [
  {
    id: 'cs2',
    name: { en: 'Counter-Strike 2', fa: 'کانتر استرایک ۲' },
    shortName: 'CS2',
    category: 'shooter',
    accentHex: '#38BDF8',
    ambientRgb: { r: 56, g: 189, b: 248 },
    allowedStageModes: ['map', 'weapon'],
    tagline: { en: 'Tactical 5v5 Shooter', fa: 'شوتر تاکتیکی ۵ به ۵' },
    styleKey: 'shooter',
    glbUrl: '/models/avatars/Soldier.glb',
    voiceName: 'Fenrir',
    personaTone: 'tactical_serious',
  },
  {
    id: 'fc27',
    name: { en: 'EA SPORTS FC 27', fa: 'اف‌سی ۲۷' },
    shortName: 'FC27',
    category: 'sports',
    accentHex: '#22C55E',
    ambientRgb: { r: 34, g: 197, b: 94 },
    allowedStageModes: ['football'],
    tagline: { en: 'Football Tactical Simulation', fa: 'شبیه‌ساز تاکتیکی فوتبال' },
    styleKey: 'sports',
    glbUrl: '/models/avatars/Michelle.glb',
    voiceName: 'Kore',
    personaTone: 'energetic_coach',
  },
  {
    id: 'warzone',
    name: { en: 'Call of Duty: Warzone', fa: 'وارزون' },
    shortName: 'WZ',
    category: 'shooter',
    accentHex: '#F59E0B',
    ambientRgb: { r: 245, g: 158, b: 11 },
    allowedStageModes: ['weapon', 'map'],
    tagline: { en: 'Battle Royale & Loadout Meta', fa: 'بتل رویال و لوداوت متا' },
    styleKey: 'battle_royale',
    glbUrl: '/models/avatars/Soldier.glb',
    voiceName: 'Fenrir',
    personaTone: 'tactical_serious',
  },
  {
    id: 'nba2k',
    name: { en: 'NBA 2K', fa: 'ان بی‌ ای 2K' },
    shortName: 'NBA2K',
    category: 'sports',
    accentHex: '#FB923C',
    ambientRgb: { r: 251, g: 146, b: 60 },
    allowedStageModes: ['basketball'],
    tagline: { en: 'Half-Court Spacing & Sets', fa: 'فاصله‌گیری و ست‌های بسکتبال' },
    styleKey: 'sports_court',
    glbUrl: '/models/avatars/Michelle.glb',
    voiceName: 'Kore',
    personaTone: 'energetic_coach',
  },
  {
    id: 'dota2',
    name: { en: 'Dota 2', fa: 'دوتا ۲' },
    shortName: 'DOTA2',
    category: 'strategy',
    accentHex: '#C084FC',
    ambientRgb: { r: 192, g: 132, b: 252 },
    allowedStageModes: ['strategy'],
    tagline: { en: 'MOBA Macro & Teamfights', fa: 'ماکرو و تیم‌فایت موبا' },
    styleKey: 'strategy',
    glbUrl: '/models/avatars/RobotExpressive.glb',
    voiceName: 'Charon',
    personaTone: 'analytical_commander',
  },
  {
    id: 'uncharted-4',
    name: { en: "Uncharted 4: A Thief's End", fa: 'آنچارتد ۴' },
    shortName: 'UC4',
    category: 'story',
    accentHex: '#818CF8',
    ambientRgb: { r: 129, g: 140, b: 248 },
    allowedStageModes: ['map'],
    tagline: { en: 'Story Adventure & Puzzles', fa: 'ماجراجویی داستانی و معماها' },
    styleKey: 'story',
    glbUrl: '/models/avatars/Xbot.glb',
    voiceName: 'Puck',
    personaTone: 'calm_guide',
  },
];

const CATEGORIES = [
  { id: 'shooter', label: { en: 'Shooter', fa: 'شوتر' } },
  { id: 'sports', label: { en: 'Sports', fa: 'ورزشی' } },
  { id: 'strategy', label: { en: 'Strategy', fa: 'استراتژی' } },
  { id: 'story', label: { en: 'Story & Puzzles', fa: 'داستانی و معما' } },
];

const BUTTON_MESH_MAP: Record<string, { mesh: string; color: string; touch?: { x: number; y: number } }> = {
  // PS5
  l1: { mesh: 'BTN_L1', color: '#38bdf8' },
  r1: { mesh: 'BTN_R1', color: '#38bdf8' },
  l2: { mesh: 'BTN_L2', color: '#22d3ee' },
  r2: { mesh: 'BTN_R2', color: '#facc15' },
  cross: { mesh: 'BTN_CROSS', color: '#60a5fa' },
  circle: { mesh: 'BTN_CIRCLE', color: '#f87171' },
  square: { mesh: 'BTN_SQUARE', color: '#f472b6' },
  triangle: { mesh: 'BTN_TRIANGLE', color: '#34d399' },
  touchpad: { mesh: 'BTN_TOUCHPAD', color: '#a78bfa' },
  // Xbox
  lb: { mesh: 'BTN_LB', color: '#4ade80' },
  rb: { mesh: 'BTN_RB', color: '#4ade80' },
  lt: { mesh: 'BTN_LT', color: '#22d3ee' },
  rt: { mesh: 'BTN_RT', color: '#facc15' },
  a: { mesh: 'BTN_A', color: '#4ade80' },
  b: { mesh: 'BTN_B', color: '#f87171' },
  x: { mesh: 'BTN_X', color: '#60a5fa' },
  y: { mesh: 'BTN_Y', color: '#fbbf24' },
  // PC
  'key-4': { mesh: 'KEY_2', color: '#38bdf8' },
  'key-w': { mesh: 'KEY_W', color: '#38bdf8' },
  'key-a': { mesh: 'KEY_A', color: '#38bdf8' },
  'key-d': { mesh: 'KEY_D', color: '#38bdf8' },
  'key-e': { mesh: 'KEY_E', color: '#34d399' },
  'key-r': { mesh: 'KEY_R', color: '#f472b6' },
  'key-c': { mesh: 'KEY_CTRL', color: '#fb923c' },
  'key-z': { mesh: 'KEY_Q', color: '#a78bfa' },
  'key-x': { mesh: 'KEY_E', color: '#38bdf8' },
  'key-tab': { mesh: 'KEY_TAB', color: '#a78bfa' },
  'key-shift': { mesh: 'KEY_SHIFT', color: '#a78bfa' },
  'key-space': { mesh: 'KEY_SPACE', color: '#34d399' },
  'mouse-left': { mesh: 'BTN_LMB', color: '#facc15' },
  'mouse-right': { mesh: 'BTN_RMB', color: '#22d3ee' },
  // iPad / Touch
  utility: { mesh: 'TOUCH_ULT', color: '#a78bfa', touch: { x: 0.5, y: 0.76 } },
  ads: { mesh: 'TOUCH_AIM', color: '#22d3ee', touch: { x: 0.72, y: 0.36 } },
  fire: { mesh: 'TOUCH_FIRE', color: '#facc15', touch: { x: 0.82, y: 0.66 } },
};

function makeSeq(
  _id: string,
  title: string,
  device: 'ps5' | 'xbox' | 'pc' | 'ipad',
  events: Array<{ id: string; buttonId: string; startMs: number; durationMs: number; label: string }>,
) {
  const duration_ms = events.reduce((max, e) => Math.max(max, e.startMs + e.durationMs), 2400) + 500;
  return {
    title,
    duration_ms,
    events: events.map((e, idx) => {
      const mapped = BUTTON_MESH_MAP[e.buttonId.toLowerCase()] ?? {
        mesh: device === 'ipad' ? 'TOUCH_FIRE' : device === 'pc' ? 'KEY_SPACE' : device === 'xbox' ? 'BTN_A' : 'BTN_CROSS',
        color: '#38bdf8',
        ...(device === 'ipad' ? { touch: { x: 0.82, y: 0.66 } } : {}),
      };
      return {
        id: e.id,
        target_mesh: mapped.mesh,
        label: e.label,
        description: e.label,
        start_ms: e.startMs,
        end_ms: e.startMs + e.durationMs,
        tilt: {
          x: idx % 2 === 0 ? 0.08 : -0.06,
          y: idx % 2 === 0 ? -0.04 : 0.05,
          z: idx % 2 === 0 ? 0.06 : -0.07,
        },
        color: mapped.color,
        ...(mapped.touch ? { touch: mapped.touch } : {}),
      };
    }),
  };
}

const SKILLS: FallbackSkill[] = [
  {
    id: 'mirage-a-execute',
    gameId: 'cs2',
    category: 'shooter',
    boardPos: { x: 24, y: 34 },
    connectedTo: ['crosshair-aim'],
    code: 'CS2-01',
    title: { en: 'Mirage A-Site Execute', fa: 'اجرای سایت A میراژ' },
    subtitle: { en: 'Utility Sync & Entry', fa: 'هماهنگی اسموک و ورود' },
    difficulty: { en: 'Competitive', fa: 'رقابتی' },
    durationSec: 54,
    summary: {
      en: 'Synchronize three utility smokes from T-Ramp and Palace to isolate Triple Box and secure default plant.',
      fa: 'سه اسموک را از T-Ramp و Palace هم‌زمان پرتاب کنید تا Triple Box ایزوله شود و پلنت پیش‌فرض امن گردد.',
    },
    coachingSteps: [
      {
        id: 'step-1',
        cueTime: '0:08',
        title: { en: 'Drop Stairs & CT Smokes Together', fa: 'پرتاب هم‌زمان اسموک پله و CT' },
        detail: {
          en: 'Throw both smokes on the same 3-second countdown so CT rotation cannot cross cleanly.',
          fa: 'هر دو اسموک را روی یک شمارش معکوس ۳ ثانیه‌ای بیندازید تا چرخش CT قطع شود.',
        },
        inputHint: 'Jump-Throw Sync',
      },
      {
        id: 'step-2',
        cueTime: '0:24',
        title: { en: 'Pop-Flash Over Ramp Roof', fa: 'پاپ‌فلاش از بالای سقف رمپ' },
        detail: {
          en: 'Wait 1.1 seconds after smokes bloom, then bank a flash behind your entry fragger.',
          fa: '۱.۱ ثانیه پس از باز شدن اسموک‌ها صبر کنید و فلاش را پشت بازیکن ورودی بیندازید.',
        },
        inputHint: '1.1s Utility Delay',
      },
      {
        id: 'step-3',
        cueTime: '0:42',
        title: { en: 'Isolate Default & Trade Palace', fa: 'ایزوله کردن دیفالت و ترید پالاس' },
        detail: {
          en: 'Clear Under-Balcony first while Palace player holds Stairs edge for the post-plant trade.',
          fa: 'ابتدا زیر بالکن را پاک‌سازی کنید در حالی که بازیکن پالاس لبه پله‌ها را برای ترید نگه می‌دارد.',
        },
        inputHint: 'Crossfire Spacing',
      },
    ],
    quickPrompts: [
      { en: 'How do I counter a CT molotov on Ramp?', fa: 'چطور مولوتوف CT روی رمپ را خنثی کنم؟' },
      { en: 'Best post-plant angle from Palace?', fa: 'بهترین زاویه پس‌ازپلنت از پالاس چیست؟' },
    ],
    voiceExplanation: {
      en: 'Throw Stairs and CT smokes together on a three-second countdown, wait one point one seconds for bloom, then bank the pop-flash over Ramp roof as your entry clears Under-Balcony.',
      fa: 'اسموک پله و CT را با شمارش معکوس سه ثانیه‌ای هم‌زمان بیندازید، یک و یک دهم ثانیه صبر کنید و سپس پاپ‌فلاش را از بالای سقف رمپ برای ورود تیم ارسال کنید.',
    },
    videoUrl: `${GTV}/ForBiggerBlazes.mp4`,
    chapters: [
      { timeSec: 8, label: { en: 'Stairs & CT Smoke Sync', fa: 'اسموک پله و CT' }, overlayNote: { en: 'Jump-throw together', fa: 'پرتاب هم‌زمان' } },
      { timeSec: 24, label: { en: 'Ramp Pop-Flash', fa: 'پاپ‌فلاش رمپ' }, overlayNote: { en: '1.1s utility delay', fa: 'تأخیر ۱.۱ ثانیه‌ای' } },
      { timeSec: 42, label: { en: 'Post-Plant Trade', fa: 'ترید پس‌ازپلنت' }, overlayNote: { en: 'Palace holds Stairs', fa: 'پالاس پله را می‌بندد' } },
    ],
    stageCommand: {
      mode: 'map',
      title: 'Mirage A-Site Execute',
      subtitle: 'T-Ramp & Palace 3-Smoke Timing + Crossfire Trade',
      payload: {
        mapId: 'mirage',
        gameTitle: 'Counter-Strike 2',
        sectorName: 'Bombsite A — Mirage',
        operationPhase: 'Utility Execute',
        pois: [
          { id: 'ramp', name: 'A Ramp', x: 22, y: 74, grid: 'B4', tier: 'major' },
          { id: 'palace', name: 'Palace', x: 18, y: 34, grid: 'B2', tier: 'major' },
          { id: 'stairs', name: 'Stairs', x: 64, y: 58, grid: 'D3', tier: 'major' },
          { id: 'ct', name: 'CT Ticket', x: 76, y: 30, grid: 'E2', tier: 'major' },
          { id: 'default', name: 'Default Plant', x: 50, y: 46, grid: 'C3', tier: 'minor' },
        ],
        zones: [
          { id: 'z-stairs', type: 'smoke', x: 64, y: 56, radius: 11, label: 'Stairs Smoke' },
          { id: 'z-ct', type: 'smoke', x: 75, y: 32, radius: 11, label: 'CT Smoke' },
          { id: 'z-plant', type: 'safe', x: 50, y: 46, radius: 10, label: 'Plant Zone' },
        ],
        markers: [
          { id: 'm1', type: 'squad', label: 'Entry', x: 34, y: 66, heading: 35, color: '#38BDF8' },
          { id: 'm2', type: 'squad', label: 'Palace', x: 26, y: 36, heading: 95, color: '#38BDF8' },
          { id: 'm3', type: 'objective', label: 'A Site', x: 50, y: 46 },
          { id: 'm4', type: 'hostile', label: 'Anchor', x: 60, y: 24 },
        ],
        routes: [
          { id: 'r1', type: 'flank', points: [[22, 74], [38, 62], [50, 46]], label: 'Ramp Entry' },
          { id: 'r2', type: 'patrol', points: [[18, 34], [36, 36], [50, 46]], label: 'Palace Trade' },
        ],
      },
    },
    controllerSequences: {
      pc: makeSeq('cs2-mirage-pc', 'Jump-Throw & Counter-Strafe', 'pc', [
        { id: 'e1', buttonId: 'key-4', startMs: 200, durationMs: 420, label: 'Equip Smoke' },
        { id: 'e2', buttonId: 'mouse-left', startMs: 700, durationMs: 500, label: 'Pin Pull' },
        { id: 'e3', buttonId: 'key-space', startMs: 1180, durationMs: 240, label: 'Jump-Throw' },
        { id: 'e4', buttonId: 'key-a', startMs: 1700, durationMs: 360, label: 'Counter-Strafe' },
      ]),
      ps5: makeSeq('cs2-mirage-ps5', 'Tactical Smoke & Entry', 'ps5', [
        { id: 'e1', buttonId: 'l1', startMs: 200, durationMs: 500, label: 'Tactical Smoke' },
        { id: 'e2', buttonId: 'cross', startMs: 760, durationMs: 320, label: 'Jump Release' },
        { id: 'e3', buttonId: 'l2', startMs: 1280, durationMs: 650, label: 'Hold Angle' },
        { id: 'e4', buttonId: 'r2', startMs: 1620, durationMs: 350, label: 'Burst Fire' },
      ]),
      xbox: makeSeq('cs2-mirage-xbox', 'Tactical Smoke & Entry', 'xbox', [
        { id: 'e1', buttonId: 'lb', startMs: 200, durationMs: 500, label: 'Tactical Smoke' },
        { id: 'e2', buttonId: 'a', startMs: 760, durationMs: 320, label: 'Jump Release' },
        { id: 'e3', buttonId: 'lt', startMs: 1280, durationMs: 650, label: 'Hold Angle' },
        { id: 'e4', buttonId: 'rt', startMs: 1620, durationMs: 350, label: 'Burst Fire' },
      ]),
      ipad: makeSeq('cs2-mirage-ipad', 'Touch Utility Sync', 'ipad', [
        { id: 'e1', buttonId: 'utility', startMs: 250, durationMs: 500, label: 'Smoke Throw' },
        { id: 'e2', buttonId: 'ads', startMs: 1000, durationMs: 650, label: 'Pre-Aim' },
        { id: 'e3', buttonId: 'fire', startMs: 1450, durationMs: 400, label: 'Tap Burst' },
      ]),
    },
  },
  {
    id: 'crosshair-aim',
    gameId: 'cs2',
    category: 'shooter',
    boardPos: { x: 46, y: 24 },
    connectedTo: ['mirage-a-execute'],
    code: 'CS2-02',
    title: { en: 'Crosshair & Counter-Strafe', fa: 'کروس‌هیر و ضداستراف' },
    subtitle: { en: 'First-Bullet Accuracy', fa: 'دقت گلوله اول' },
    difficulty: { en: 'Core', fa: 'پایه' },
    durationSec: 40,
    summary: {
      en: 'Keep crosshair at head level while pre-aiming common angles and tapping the opposite strafe key before firing.',
      fa: 'کروس‌هیر را هم‌سطح سر نگه دارید و درست قبل از شلیک کلید حرکت مخالف را بزنید.',
    },
    coachingSteps: [
      {
        id: 'cs-1',
        cueTime: '0:05',
        title: { en: 'Lock Head-Height Reference', fa: 'تثبیت ارتفاع سر' },
        detail: {
          en: 'Trace box tops and wall seams so your reticle never dips toward the floor during swings.',
          fa: 'لبه‌های جعبه و خطوط دیوار را مبنا بگیرید تا نشانه هنگام حرکت پایین نیاید.',
        },
        inputHint: 'Pre-Aim',
      },
      {
        id: 'cs-2',
        cueTime: '0:18',
        title: { en: 'Tap Opposite Movement Key', fa: 'ضربه به کلید مخالف' },
        detail: {
          en: 'Release D and tap A for 60ms to zero velocity before firing a two-bullet burst.',
          fa: 'کلید D را رها کرده و A را لحظه‌ای بزنید تا سرعت صفر شود، سپس شلیک کنید.',
        },
        inputHint: 'A / D Stop',
      },
    ],
    quickPrompts: [
      { en: 'What velocity threshold gives full rifle accuracy?', fa: 'چه سرعتی برای دقت کامل رایفل لازم است؟' },
    ],
    videoUrl: `${GTV}/ForBiggerEscapes.mp4`,
    chapters: [
      { timeSec: 5, label: { en: 'Head-Level Sweep', fa: 'تنظیم ارتفاع سر' }, overlayNote: { en: 'Hold angle height', fa: 'زاویه هم‌سطح سر' } },
      { timeSec: 18, label: { en: 'Counter-Strafe Timing', fa: 'زمان‌بندی ضداستراف' }, overlayNote: { en: '60ms stop tap', fa: 'توقف ۶۰ میلی‌ثانیه‌ای' } },
    ],
    stageCommand: {
      mode: 'weapon',
      title: 'AK-47 First-Bullet Recoil Discipline',
      subtitle: 'Counter-Strafe Reset & 4-Bullet Pull-Down',
      payload: {
        chassis: 'assault_rifle',
        weaponName: 'AK-47 Tactical',
        gameTitle: 'Counter-Strike 2',
        caliber: '7.62x39mm',
        blueprintAccent: '#38BDF8',
        highlightedSlot: 'muzzle',
        attachments: {
          optic: { id: 'iron', name: 'Precision Iron Sight', slot: 'optic', variant: 'stock', statDelta: { accuracy: 4 }, calloutNote: 'Clean head-level sight picture.' },
          muzzle: { id: 'comp', name: 'Stabilized Compensator', slot: 'muzzle', variant: 'tactical', statDelta: { control: 8 }, calloutNote: 'Reduces vertical climb on bullets 1-4.' },
          barrel: { id: 'heavy', name: 'Match Barrel', slot: 'barrel', variant: 'match', statDelta: { accuracy: 6 }, calloutNote: 'Tightens first-shot spread.' },
          underbarrel: { id: 'grip', name: 'Angled Handguard', slot: 'underbarrel', variant: 'angled', statDelta: { mobility: 5 }, calloutNote: 'Faster micro-peek transitions.' },
          magazine: { id: 'std', name: '30-Round Steel Mag', slot: 'magazine', variant: 'std', statDelta: { fireRate: 2 }, calloutNote: 'Standard 30-round burst rhythm.' },
          stock: { id: 'fixed', name: 'Tactical Stock', slot: 'stock', variant: 'fixed', statDelta: { control: 5 }, calloutNote: 'Stabilizes counter-strafe recovery.' },
        },
        stats: { damage: 88, accuracy: 82, fireRate: 74, mobility: 76, control: 79 },
      },
    },
    controllerSequences: {
      pc: makeSeq('cs2-aim-pc', 'Counter-Strafe Burst', 'pc', [
        { id: 'e1', buttonId: 'key-d', startMs: 150, durationMs: 650, label: 'Wide Swing' },
        { id: 'e2', buttonId: 'key-a', startMs: 820, durationMs: 180, label: 'Counter-Strafe' },
        { id: 'e3', buttonId: 'mouse-left', startMs: 920, durationMs: 280, label: '2-Bullet Burst' },
      ]),
      ps5: makeSeq('cs2-aim-ps5', 'Peek & Burst', 'ps5', [
        { id: 'e1', buttonId: 'l2', startMs: 250, durationMs: 900, label: 'Hold Sightline' },
        { id: 'e2', buttonId: 'r2', startMs: 700, durationMs: 300, label: 'Headshot Burst' },
      ]),
      xbox: makeSeq('cs2-aim-xbox', 'Peek & Burst', 'xbox', [
        { id: 'e1', buttonId: 'lt', startMs: 250, durationMs: 900, label: 'Hold Sightline' },
        { id: 'e2', buttonId: 'rt', startMs: 700, durationMs: 300, label: 'Headshot Burst' },
      ]),
      ipad: makeSeq('cs2-aim-ipad', 'Touch Peek Burst', 'ipad', [
        { id: 'e1', buttonId: 'ads', startMs: 250, durationMs: 900, label: 'Pre-Aim' },
        { id: 'e2', buttonId: 'fire', startMs: 720, durationMs: 320, label: 'Burst' },
      ]),
    },
  },
  {
    id: 'high-press',
    gameId: 'fc27',
    category: 'sports',
    boardPos: { x: 68, y: 36 },
    connectedTo: [],
    code: 'FC-01',
    title: { en: '4-3-3 High Press Trap', fa: 'تله پرس بالای ۴-۳-۳' },
    subtitle: { en: 'Half-Space Triggers', fa: 'تریگرهای نیم‌فضا' },
    difficulty: { en: 'Advanced', fa: 'پیشرفته' },
    durationSec: 46,
    summary: {
      en: 'Pin opposing fullbacks with wide wingers while midfielders screen central lanes and trigger second-man press on backward touches.',
      fa: 'فول‌بک‌های حریف را با وینگرها پین کنید و هنگام کنترل رو به عقب حریف، پرس دوم را فعال کنید.',
    },
    coachingSteps: [
      {
        id: 'fc-1',
        cueTime: '0:06',
        title: { en: 'Cut Central Passing Lanes First', fa: 'بستن کانال‌های مرکزی' },
        detail: {
          en: 'Shade your CDM toward the pivot before sprinting so the opponent is forced wide.',
          fa: 'ابتدا هافبک دفاعی را روی خط پاس مرکزی بگذارید تا حریف به کناره رانده شود.',
        },
        inputHint: 'L2 Jockey',
      },
      {
        id: 'fc-2',
        cueTime: '0:21',
        title: { en: 'Trigger Second-Man Press on Touchline', fa: 'فعال‌سازی پرس دوم در کناره' },
        detail: {
          en: 'Tap R1 only when the fullback faces their own goal, then intercept the square pass.',
          fa: 'وقتی مدافع کناری پشت به زمین شماست R1 را بزنید و پاس عرضی را قطع کنید.',
        },
        inputHint: 'R1 Contain',
      },
    ],
    quickPrompts: [
      { en: 'How do I avoid exposing the far-side winger?', fa: 'چطور از باز شدن سمت مخالف جلوگیری کنم؟' },
    ],
    videoUrl: `${GTV}/ForBiggerFun.mp4`,
    chapters: [
      { timeSec: 6, label: { en: 'Central Cover Shadow', fa: 'سایه پوشش مرکزی' }, overlayNote: { en: 'Hold L2 jockey', fa: 'کنترل با L2' } },
      { timeSec: 21, label: { en: 'Touchline Press Trap', fa: 'تله پرس کناره' }, overlayNote: { en: 'Trigger R1 press', fa: 'پرس دوم با R1' } },
    ],
    stageCommand: {
      mode: 'football',
      title: '4-3-3 Vertical High Press',
      subtitle: 'Half-Space Runs & Touchline Trap',
      payload: {
        formation: '4-3-3',
        teamName: 'Home XI',
        opponentName: 'Away XI',
        phase: 'High Press Trap',
        players: [
          { id: 'gk', number: 1, role: 'GK', team: 'home', x: 10, y: 50 },
          { id: 'lb', number: 3, role: 'LB', team: 'home', x: 32, y: 18 },
          { id: 'lcb', number: 4, role: 'CB', team: 'home', x: 28, y: 38 },
          { id: 'rcb', number: 5, role: 'CB', team: 'home', x: 28, y: 62 },
          { id: 'rb', number: 2, role: 'RB', team: 'home', x: 32, y: 82 },
          { id: 'cdm', number: 6, role: 'CDM', team: 'home', x: 46, y: 50 },
          { id: 'lcm', number: 8, role: 'CM', team: 'home', x: 58, y: 32 },
          { id: 'rcm', number: 10, role: 'CM', team: 'home', x: 58, y: 68 },
          { id: 'lw', number: 11, role: 'LW', team: 'home', x: 74, y: 20 },
          { id: 'st', number: 9, role: 'ST', team: 'home', x: 78, y: 50 },
          { id: 'rw', number: 7, role: 'RW', team: 'home', x: 74, y: 80 },
        ],
        ball: { x: 74, y: 22 },
        arrows: [
          { id: 'a1', type: 'run', from: [74, 20], to: [82, 16], label: 'Press' },
          { id: 'a2', type: 'pass', from: [58, 32], to: [72, 34], label: 'Trap' },
        ],
        zones: [{ id: 'z1', x: 70, y: 12, width: 20, height: 26, label: 'Press Trap', color: '#22C55E' }],
      },
    },
    controllerSequences: {
      ps5: makeSeq('fc27-press-ps5', 'Jockey + Second-Man Press', 'ps5', [
        { id: 'e1', buttonId: 'l2', startMs: 200, durationMs: 900, label: 'Jockey Lane' },
        { id: 'e2', buttonId: 'r1', startMs: 750, durationMs: 650, label: '2nd Man Press' },
        { id: 'e3', buttonId: 'circle', startMs: 1450, durationMs: 300, label: 'Standing Tackle' },
      ]),
      xbox: makeSeq('fc27-press-xbox', 'Jockey + Second-Man Press', 'xbox', [
        { id: 'e1', buttonId: 'lt', startMs: 200, durationMs: 900, label: 'Jockey Lane' },
        { id: 'e2', buttonId: 'rb', startMs: 750, durationMs: 650, label: '2nd Man Press' },
        { id: 'e3', buttonId: 'b', startMs: 1450, durationMs: 300, label: 'Standing Tackle' },
      ]),
      pc: makeSeq('fc27-press-pc', 'Jockey & Press', 'pc', [
        { id: 'e1', buttonId: 'key-shift', startMs: 250, durationMs: 850, label: 'Jockey' },
        { id: 'e2', buttonId: 'key-e', startMs: 900, durationMs: 550, label: 'Press Trigger' },
      ]),
      ipad: makeSeq('fc27-press-ipad', 'Touch Contain', 'ipad', [
        { id: 'e1', buttonId: 'ads', startMs: 250, durationMs: 800, label: 'Contain' },
      ]),
    },
  },
  {
    id: 'loadout-rotation',
    gameId: 'warzone',
    category: 'shooter',
    boardPos: { x: 30, y: 68 },
    connectedTo: [],
    code: 'WZ-01',
    title: { en: 'Mid-Range Beam & Rotation', fa: 'شلیک میان‌برد و چرخش زون' },
    subtitle: { en: 'High-Ground Pin', fa: 'کنترل ارتفاع زون' },
    difficulty: { en: 'Competitive', fa: 'رقابتی' },
    durationSec: 44,
    summary: {
      en: 'Rotate early to high ground before Circle 4 closes and pair a low-recoil AR with a fast close-range SMG.',
      fa: 'پیش از بسته شدن زون ۴ به ارتفاع بروید و یک AR کم‌لگد را با SMG سریع ترکیب کنید.',
    },
    coachingSteps: [
      {
        id: 'wz-1',
        cueTime: '0:07',
        title: { en: 'Claim High Ground Before Zone Pull', fa: 'تصاحب ارتفاع پیش از حرکت زون' },
        detail: {
          en: 'Move 25 seconds before gas collapse to gatekeep late-rotating squads.',
          fa: '۲۵ ثانیه پیش از حرکت گاز جابه‌جا شوید تا تیم‌های جا‌مانده را کنترل کنید.',
        },
        inputHint: 'Early Rotate',
      },
    ],
    quickPrompts: [
      { en: 'Best barrel and muzzle for mid-range recoil?', fa: 'بهترین لوله و دهانه برای کنترل لگد میان‌برد؟' },
    ],
    videoUrl: `${GTV}/ForBiggerJoy.mp4`,
    chapters: [{ timeSec: 7, label: { en: 'Circle 4 Rotation', fa: 'چرخش زون ۴' }, overlayNote: { en: 'Hold elevation', fa: 'حفظ ارتفاع' } }],
    stageCommand: {
      mode: 'weapon',
      title: 'Mid-Range AR — Recoil & ADS Balance',
      subtitle: 'Stabilized Barrel, Optic Clarity & Sprint-to-Fire',
      payload: {
        chassis: 'assault_rifle',
        weaponName: 'MCW Meta Build',
        gameTitle: 'Call of Duty: Warzone',
        caliber: '5.56 NATO',
        blueprintAccent: '#F59E0B',
        highlightedSlot: 'barrel',
        attachments: {
          optic: { id: 'nmk', name: 'JAK Glassless Optic', slot: 'optic', variant: 'reflex', statDelta: { accuracy: 7 }, calloutNote: 'Zero visual bounce during sustained fire.' },
          muzzle: { id: 'casus', name: 'Casus Brake', slot: 'muzzle', variant: 'brake', statDelta: { control: 10 }, calloutNote: 'Eliminates horizontal drift at 50m.' },
          barrel: { id: 'cyclone', name: '16.5" Cyclone Long Barrel', slot: 'barrel', variant: 'long', statDelta: { damage: 6, accuracy: 8 }, calloutNote: 'Extends bullet velocity for moving targets.' },
          underbarrel: { id: 'bruen', name: 'Bruen Heavy Support', slot: 'underbarrel', variant: 'angled', statDelta: { control: 6 }, calloutNote: 'Steadies idle sway.' },
          magazine: { id: 'mag60', name: '60-Round Drum', slot: 'magazine', variant: 'extended', statDelta: { mobility: -4 }, calloutNote: 'Wipes full quads without reloading.' },
          stock: { id: 'heavy', name: 'RB Regal Heavy Stock', slot: 'stock', variant: 'heavy', statDelta: { control: 5 }, calloutNote: 'Locks gun kick.' },
        },
        stats: { damage: 82, accuracy: 91, fireRate: 78, mobility: 69, control: 92 },
      },
    },
    controllerSequences: {
      ps5: makeSeq('wz-beam-ps5', 'Slide Cancel & Beam', 'ps5', [
        { id: 'e1', buttonId: 'circle', startMs: 200, durationMs: 260, label: 'Slide' },
        { id: 'e2', buttonId: 'cross', startMs: 520, durationMs: 220, label: 'Cancel Stand' },
        { id: 'e3', buttonId: 'l2', startMs: 780, durationMs: 900, label: 'ADS Lock' },
        { id: 'e4', buttonId: 'r2', startMs: 900, durationMs: 750, label: 'Sustained Fire' },
      ]),
      xbox: makeSeq('wz-beam-xbox', 'Slide Cancel & Beam', 'xbox', [
        { id: 'e1', buttonId: 'b', startMs: 200, durationMs: 260, label: 'Slide' },
        { id: 'e2', buttonId: 'a', startMs: 520, durationMs: 220, label: 'Cancel Stand' },
        { id: 'e3', buttonId: 'lt', startMs: 780, durationMs: 900, label: 'ADS Lock' },
        { id: 'e4', buttonId: 'rt', startMs: 900, durationMs: 750, label: 'Sustained Fire' },
      ]),
      pc: makeSeq('wz-beam-pc', 'Slide Cancel & Beam', 'pc', [
        { id: 'e1', buttonId: 'key-c', startMs: 200, durationMs: 260, label: 'Slide' },
        { id: 'e2', buttonId: 'key-space', startMs: 520, durationMs: 220, label: 'Jump Cancel' },
        { id: 'e3', buttonId: 'mouse-right', startMs: 780, durationMs: 880, label: 'ADS' },
        { id: 'e4', buttonId: 'mouse-left', startMs: 900, durationMs: 700, label: 'Fire' },
      ]),
      ipad: makeSeq('wz-beam-ipad', 'Touch Slide & Beam', 'ipad', [
        { id: 'e1', buttonId: 'ads', startMs: 300, durationMs: 900, label: 'ADS' },
        { id: 'e2', buttonId: 'fire', startMs: 450, durationMs: 700, label: 'Fire' },
      ]),
    },
  },
  {
    id: 'horns-spacing',
    gameId: 'nba2k',
    category: 'sports',
    boardPos: { x: 74, y: 66 },
    connectedTo: [],
    code: 'NBA-01',
    title: { en: 'Horns Rip & Short-Roll', fa: 'ست هورنز و شورت‌رول' },
    subtitle: { en: '4-on-3 Reads', fa: 'خوانش برتری ۴ به ۳' },
    difficulty: { en: 'Advanced', fa: 'پیشرفته' },
    durationSec: 42,
    summary: {
      en: 'Keep weak-side corners wide so the rolling big punishes the low-man defender with a lob or corner kick-out.',
      fa: 'کرنرهای سمت ضعیف را باز نگه دارید تا بازیکن رول‌کننده با لوب یا پاس کرنر دفاع را تنبیه کند.',
    },
    coachingSteps: [
      {
        id: 'nba-1',
        cueTime: '0:08',
        title: { en: 'Read the Low-Man Help Defender', fa: 'خواندن مدافع کمکی پایین' },
        detail: {
          en: 'If the low-man tags the roll, skip immediately to the weak-side corner shooter.',
          fa: 'اگر مدافع کمکی روی رول آمد، بلافاصله پاس به شوت‌زن کرنر بدهید.',
        },
        inputHint: 'Icon Pass',
      },
    ],
    quickPrompts: [
      { en: 'When should I throw the lob vs bounce pass?', fa: 'چه زمانی پاس لوب بهتر از پاس زمینی است؟' },
    ],
    videoUrl: `${GTV}/ForBiggerMeltdowns.mp4`,
    chapters: [{ timeSec: 8, label: { en: 'Elbow Screen Read', fa: 'خوانش اسکرین البو' }, overlayNote: { en: 'Watch low-man tag', fa: 'توجه به مدافع پایین' } }],
    stageCommand: {
      mode: 'basketball',
      title: 'Horns Rip & Short-Roll',
      subtitle: 'Elbow Screen Angle, Paint Dive & Corner Shooters',
      payload: {
        setName: 'Horns Rip',
        offenseLabel: 'Offense',
        defenseLabel: 'Defense',
        players: [
          { id: 'pg', number: 1, role: 'PG', team: 'offense', x: 50, y: 78 },
          { id: 'sg', number: 2, role: 'SG', team: 'offense', x: 14, y: 24 },
          { id: 'sf', number: 3, role: 'SF', team: 'offense', x: 86, y: 24 },
          { id: 'pf', number: 4, role: 'PF', team: 'offense', x: 34, y: 54 },
          { id: 'c', number: 5, role: 'C', team: 'offense', x: 66, y: 54 },
        ],
        ball: { x: 50, y: 75 },
        actions: [
          { id: 'act1', type: 'screen', from: [34, 54], to: [46, 68], label: 'Elbow Screen' },
          { id: 'act2', type: 'cut', from: [34, 54], to: [50, 26], label: 'Short-Roll' },
          { id: 'act3', type: 'pass', from: [50, 32], to: [86, 24], label: 'Corner Kick' },
        ],
      },
    },
    controllerSequences: {
      ps5: makeSeq('nba-horns-ps5', 'Call Screen & Icon Pass', 'ps5', [
        { id: 'e1', buttonId: 'l1', startMs: 200, durationMs: 650, label: 'Call Screen' },
        { id: 'e2', buttonId: 'r1', startMs: 950, durationMs: 350, label: 'Icon Pass' },
        { id: 'e3', buttonId: 'square', startMs: 1400, durationMs: 380, label: 'Corner 3' },
      ]),
      xbox: makeSeq('nba-horns-xbox', 'Call Screen & Icon Pass', 'xbox', [
        { id: 'e1', buttonId: 'lb', startMs: 200, durationMs: 650, label: 'Call Screen' },
        { id: 'e2', buttonId: 'rb', startMs: 950, durationMs: 350, label: 'Icon Pass' },
        { id: 'e3', buttonId: 'x', startMs: 1400, durationMs: 380, label: 'Corner 3' },
      ]),
      pc: makeSeq('nba-horns-pc', 'Screen & Kick', 'pc', [
        { id: 'e1', buttonId: 'key-tab', startMs: 250, durationMs: 600, label: 'Screen' },
        { id: 'e2', buttonId: 'key-space', startMs: 1050, durationMs: 380, label: 'Shoot' },
      ]),
      ipad: makeSeq('nba-horns-ipad', 'Touch Screen Pass', 'ipad', [
        { id: 'e1', buttonId: 'fire', startMs: 300, durationMs: 500, label: 'Pass' },
      ]),
    },
  },
  {
    id: 'lane-gank',
    gameId: 'dota2',
    category: 'strategy',
    boardPos: { x: 52, y: 74 },
    connectedTo: [],
    code: 'DOTA-01',
    title: { en: 'Wave Tempo & Roshan Window', fa: 'تمپو ویو و پنجره روشن' },
    subtitle: { en: 'Vision & Objective Sync', fa: 'کنترل ویژن و آبجکتیو' },
    difficulty: { en: 'Strategic', fa: 'استراتژیک' },
    durationSec: 50,
    summary: {
      en: 'Shove side waves before placing deep river vision so your squad takes Roshan uncontested.',
      fa: 'پیش از کاشت وارد در رودخانه، لاین‌های کناری را پوش کنید تا تیم بدون مزاحمت روشن را بگیرد.',
    },
    coachingSteps: [
      {
        id: 'dota-1',
        cueTime: '0:09',
        title: { en: 'Shove Side Lanes Before Smoke', fa: 'پوش لاین‌های کناری پیش از اسموک' },
        detail: {
          en: 'Force enemy cores to show on waves before popping Smoke of Deceit.',
          fa: 'کورهای حریف را مجبور به دفاع از ویو کنید تا قبل از اسموک جایشان لو برود.',
        },
        inputHint: 'Wave Push',
      },
    ],
    quickPrompts: [
      { en: 'Where should the Observer Ward go for Roshan?', fa: 'بهترین جای آبزرور وارد برای روشن کجاست؟' },
    ],
    videoUrl: `${GTV}/SubaruOutbackOnStreetAndDirts.mp4`,
    chapters: [{ timeSec: 9, label: { en: 'River Vision Setup', fa: 'چیدمان ویژن رودخانه' }, overlayNote: { en: 'Deep observer ward', fa: 'وارد عمقی' } }],
    stageCommand: {
      mode: 'strategy',
      title: '3-Lane Tempo & Objective Window',
      subtitle: 'River Vision, Wave Push & Roshan Setup',
      payload: {
        game: 'dota2',
        gameLabel: 'Dota 2',
        mapTitle: 'Radiant Roshan Window',
        matchClock: '24:30',
        units: [
          { id: 'u1', name: 'Earthshaker', heroKey: 'earthshaker', role: 'Pos 4', team: 'radiant', x: 46, y: 44, level: 14, ultimateReady: true },
          { id: 'u2', name: 'Juggernaut', heroKey: 'juggernaut', role: 'Pos 1', team: 'radiant', x: 54, y: 50, level: 18, ultimateReady: true },
          { id: 'u3', name: 'Storm Spirit', heroKey: 'storm_spirit', role: 'Pos 2', team: 'radiant', x: 42, y: 38, level: 17, ultimateReady: true },
        ],
        objectives: [
          { id: 'rosh', type: 'roshan', label: 'Roshan Pit', timer: 'LIVE', x: 38, y: 34, team: 'neutral' },
          { id: 't2', type: 'tower', label: 'Dire Mid T2', x: 66, y: 34, team: 'dire' },
        ],
        wards: [{ id: 'w1', type: 'observer', x: 52, y: 34, radius: 14, team: 'radiant' }],
        actions: [{ id: 'a1', type: 'gank', from: [46, 44], to: [38, 34], label: 'Smoke Wrap' }],
      },
    },
    controllerSequences: {
      pc: makeSeq('dota-smoke-pc', 'Smoke + Blink Echo', 'pc', [
        { id: 'e1', buttonId: 'key-z', startMs: 200, durationMs: 360, label: 'Smoke of Deceit' },
        { id: 'e2', buttonId: 'key-x', startMs: 850, durationMs: 260, label: 'Blink In' },
        { id: 'e3', buttonId: 'key-r', startMs: 1180, durationMs: 340, label: 'Echo Slam' },
      ]),
      ps5: makeSeq('dota-smoke-ps5', 'Objective Combo', 'ps5', [
        { id: 'e1', buttonId: 'l1', startMs: 300, durationMs: 400, label: 'Smoke' },
        { id: 'e2', buttonId: 'triangle', startMs: 900, durationMs: 380, label: 'Ultimate' },
      ]),
      xbox: makeSeq('dota-smoke-xbox', 'Objective Combo', 'xbox', [
        { id: 'e1', buttonId: 'lb', startMs: 300, durationMs: 400, label: 'Smoke' },
        { id: 'e2', buttonId: 'y', startMs: 900, durationMs: 380, label: 'Ultimate' },
      ]),
      ipad: makeSeq('dota-smoke-ipad', 'Touch Engage', 'ipad', [
        { id: 'e1', buttonId: 'fire', startMs: 350, durationMs: 420, label: 'Engage' },
      ]),
    },
  },
  {
    id: 'bell-tower-puzzle',
    gameId: 'uncharted-4',
    category: 'story',
    boardPos: { x: 48, y: 50 },
    connectedTo: [],
    code: 'UC4-11',
    title: { en: 'Bell Tower Symbol Puzzle', fa: 'معمای نمادهای برج ناقوس' },
    subtitle: { en: 'Chapter 11 — Hidden in Plain Sight', fa: 'فصل ۱۱ — پنهان در دیدرس' },
    difficulty: { en: 'Story Puzzle', fa: 'معمای داستانی' },
    durationSec: 60,
    summary: {
      en: 'Align the four pirate sigil wheels in the bell tower to match the zodiac symbols sketched in Nathan Drake’s journal.',
      fa: 'چهار چرخ نماد دزدان دریایی در برج ناقوس را مطابق طرح دفترچه نیتن دریک هم‌راستا کنید.',
    },
    symbolSequence: ['Gemini', 'Leo', 'Scorpio', 'Aquarius'],
    voiceExplanation: {
      en: 'Open Nathan Drake’s journal with the Touchpad, then rotate the four wall sigils clockwise to Gemini, Leo, Scorpio, and Aquarius using Triangle and Left Stick.',
      fa: 'با تاچ‌پد دفترچه نیتن دریک را باز کنید و سپس چهار نماد دیوار را با دکمه مثلث به ترتیب روی جوزا، اسد، عقرب و دلو تنظیم کنید.',
    },
    coachingSteps: [
      {
        id: 'uc4-1',
        cueTime: '0:06',
        title: { en: 'Inspect Drake’s Journal Grid', fa: 'بررسی جدول دفترچه دریک' },
        detail: {
          en: 'Press Touchpad to compare the four corner sigils against the zodiac chart.',
          fa: 'دکمه تاچ‌پد را بزنید تا چهار نماد گوشه‌ها را با نقشه دفترچه تطبیق دهید.',
        },
        inputHint: 'Touchpad',
      },
      {
        id: 'uc4-2',
        cueTime: '0:22',
        title: { en: 'Rotate Top-Left & Top-Right Wheels', fa: 'چرخاندن چرخ‌های بالا چپ و راست' },
        detail: {
          en: 'Interact with Triangle and rotate Top-Left to Gemini and Top-Right to Leo.',
          fa: 'با دکمه مثلث تعامل کنید و بالا چپ را روی Gemini و بالا راست را روی Leo بگذارید.',
        },
        inputHint: 'Triangle + L-Stick',
      },
      {
        id: 'uc4-3',
        cueTime: '0:40',
        title: { en: 'Lock Bottom Sigils & Ring Bell', fa: 'قفل کردن نمادهای پایین و زنگ برج' },
        detail: {
          en: 'Set Bottom-Left to Scorpio and Bottom-Right to Aquarius, then pull the center lever.',
          fa: 'پایین چپ را روی Scorpio و پایین راست را روی Aquarius قرار دهید و اهرم مرکزی را بکشید.',
        },
        inputHint: 'Triangle Confirm',
      },
    ],
    quickPrompts: [
      { en: 'Which order do I ring the bells after the sigils?', fa: 'بعد از نمادها ناقوس‌ها را به چه ترتیبی بزنم؟' },
    ],
    videoUrl: `${GTV}/ForBiggerBlazes.mp4`,
    chapters: [
      { timeSec: 6, label: { en: 'Journal Sketch Check', fa: 'بررسی دفترچه' }, overlayNote: { en: 'Open Touchpad journal', fa: 'باز کردن دفترچه' } },
      { timeSec: 22, label: { en: 'Align Zodiac Dials', fa: 'تنظیم چرخ نمادها' }, overlayNote: { en: 'Gemini -> Leo -> Scorpio -> Aquarius', fa: 'تطبیق چهار نماد' } },
    ],
    stageCommand: {
      mode: 'map',
      title: 'Bell Tower Sigil Alignment',
      subtitle: 'Chapter 11 — Four Zodiac Dial Positions',
      payload: {
        mapId: 'harbor',
        gameTitle: "Uncharted 4: A Thief's End",
        sectorName: 'Madagascar Bell Tower',
        operationPhase: 'Puzzle Alignment',
        pois: [
          { id: 'p1', name: '1. Gemini Dial', x: 28, y: 30, grid: 'A1', tier: 'major' },
          { id: 'p2', name: '2. Leo Dial', x: 72, y: 30, grid: 'B1', tier: 'major' },
          { id: 'p3', name: '3. Scorpio Dial', x: 28, y: 70, grid: 'A2', tier: 'major' },
          { id: 'p4', name: '4. Aquarius Dial', x: 72, y: 70, grid: 'B2', tier: 'major' },
        ],
        zones: [{ id: 'z-center', type: 'safe', x: 50, y: 50, radius: 12, label: 'Center Lever' }],
        markers: [{ id: 'm-lever', type: 'objective', label: 'Unlock Mechanism', x: 50, y: 50 }],
        routes: [{ id: 'r-order', type: 'patrol', points: [[28, 30], [72, 30], [28, 70], [72, 70], [50, 50]], label: 'Solve Order' }],
      },
    },
    controllerSequences: {
      ps5: makeSeq('uc4-puzzle-ps5', 'PS5 Journal & Dial Align', 'ps5', [
        { id: 'e1', buttonId: 'touchpad', startMs: 180, durationMs: 420, label: 'Open Journal' },
        { id: 'e2', buttonId: 'triangle', startMs: 780, durationMs: 360, label: 'Grab Dial' },
        { id: 'e3', buttonId: 'r1', startMs: 1260, durationMs: 420, label: 'Rotate Clockwise' },
        { id: 'e4', buttonId: 'cross', startMs: 1800, durationMs: 320, label: 'Confirm Sigil' },
      ]),
      xbox: makeSeq('uc4-puzzle-xbox', 'Journal & Dial Align', 'xbox', [
        { id: 'e1', buttonId: 'y', startMs: 300, durationMs: 400, label: 'Grab Dial' },
        { id: 'e2', buttonId: 'rb', startMs: 900, durationMs: 420, label: 'Rotate' },
        { id: 'e3', buttonId: 'a', startMs: 1500, durationMs: 320, label: 'Confirm' },
      ]),
      pc: makeSeq('uc4-puzzle-pc', 'Keyboard Dial Align', 'pc', [
        { id: 'e1', buttonId: 'key-tab', startMs: 200, durationMs: 400, label: 'Journal' },
        { id: 'e2', buttonId: 'key-e', startMs: 800, durationMs: 380, label: 'Interact' },
      ]),
      ipad: makeSeq('uc4-puzzle-ipad', 'Touch Dial Align', 'ipad', [
        { id: 'e1', buttonId: 'fire', startMs: 350, durationMs: 420, label: 'Rotate Dial' },
      ]),
    },
  },
];

function findGame(gameId: string): FallbackGame | undefined {
  const clean = gameId.trim().toLowerCase();
  return GAMES.find((g) => g.id.toLowerCase() === clean);
}

function findSkill(gameId: string, topicId?: string): FallbackSkill | undefined {
  const gClean = gameId.trim().toLowerCase();
  const gameSkills = SKILLS.filter((s) => s.gameId.toLowerCase() === gClean);
  if (!topicId) return gameSkills[0];
  const tClean = topicId.trim().toLowerCase();
  return gameSkills.find((s) => s.id.toLowerCase() === tClean) ?? gameSkills[0];
}

function detectGameFromText(text: string, hintGameId?: string): { game: FallbackGame; skill: FallbackSkill } {
  const hinted = hintGameId ? findGame(hintGameId) : undefined;
  const blob = text.toLowerCase();

  if (blob.includes('uncharted') || blob.includes('puzzle') || blob.includes('معما') || blob.includes('bell') || blob.includes('drake')) {
    const g = findGame('uncharted-4')!;
    return { game: g, skill: findSkill(g.id)! };
  }
  if (blob.includes('mirage') || blob.includes('cs2') || blob.includes('smoke') || blob.includes('counter-strike')) {
    const g = findGame('cs2')!;
    return { game: g, skill: findSkill(g.id)! };
  }
  if (blob.includes('fc27') || blob.includes('fifa') || blob.includes('press') || blob.includes('فوتبال')) {
    const g = findGame('fc27')!;
    return { game: g, skill: findSkill(g.id)! };
  }
  if (blob.includes('warzone') || blob.includes('loadout')) {
    const g = findGame('warzone')!;
    return { game: g, skill: findSkill(g.id)! };
  }
  if (blob.includes('nba') || blob.includes('horns')) {
    const g = findGame('nba2k')!;
    return { game: g, skill: findSkill(g.id)! };
  }
  if (blob.includes('dota') || blob.includes('roshan')) {
    const g = findGame('dota2')!;
    return { game: g, skill: findSkill(g.id)! };
  }
  if (hinted) {
    return { game: hinted, skill: findSkill(hinted.id) ?? SKILLS[0] };
  }
  const storyGame = findGame('uncharted-4')!;
  return { game: storyGame, skill: findSkill(storyGame.id)! };
}

function resolveLang(req: Request): 'en' | 'fa' {
  const raw = String(req.query.lang ?? req.body?.lang ?? req.headers['accept-language'] ?? 'en')
    .trim()
    .toLowerCase();
  return raw.startsWith('fa') ? 'fa' : 'en';
}

export function registerV1RoutesWithFallback(app: Express, upstreamOrigin: string) {
  const cleanUpstream = upstreamOrigin.replace(/\/+$/, '');

  async function tryProxy(req: Request, res: Response): Promise<boolean> {
    if (!cleanUpstream) return false;
    try {
      const targetUrl = `${cleanUpstream}${req.originalUrl}`;
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (req.headers['accept-language']) headers['Accept-Language'] = String(req.headers['accept-language']);
      if (req.headers['content-type']) headers['Content-Type'] = String(req.headers['content-type']);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 1800);
      const upstream = await fetch(targetUrl, {
        method: req.method,
        headers,
        body: req.method !== 'GET' && req.method !== 'HEAD' && req.body ? JSON.stringify(req.body) : undefined,
        signal: controller.signal,
      });
      clearTimeout(timer);
      const text = await upstream.text();
      res.status(upstream.status);
      res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/json');
      res.send(text);
      return true;
    } catch {
      return false;
    }
  }

  app.get('/api/v1/health', async (req, res) => {
    if (await tryProxy(req, res)) return;
    res.json({ success: true, data: { ok: true, mode: 'local-api-fallback' } });
  });

  app.get('/api/v1/games', async (req, res) => {
    if (await tryProxy(req, res)) return;
    res.json({ success: true, data: { games: GAMES, categories: CATEGORIES } });
  });

  app.get('/api/v1/suggestions', async (req, res) => {
    if (await tryProxy(req, res)) return;
    const q = String(req.query.q ?? '').trim().toLowerCase();
    if (q.length < 2) {
      res.json({ success: true, data: { suggestions: [], items: [] } });
      return;
    }
    type SuggestionItem = {
      id: string;
      title: string;
      gameId: string;
      gameName: string;
      topicId: string;
      category: string;
      modes: Array<'video' | 'controller' | 'tactics'>;
      rating: number;
    };
    const pool: SuggestionItem[] = [];
    for (const s of SKILLS) {
      const game = findGame(s.gameId);
      const gameName = game ? game.name?.en || game.shortName : s.gameId;
      const skillTitle = s.title?.en || s.code;
      const modes: Array<'video' | 'controller' | 'tactics'> = [];
      if (s.videoUrl) modes.push('video');
      if (s.controllerSequences && Object.keys(s.controllerSequences).length > 0) {
        modes.push('controller');
      }
      if (s.stageCommand) modes.push('tactics');
      const rating = Math.min(99, 88 + (s.durationSec ? Math.min(10, Math.round(s.durationSec / 6)) : 4));

      pool.push({
        id: `${s.id}-main`,
        title: `${skillTitle} — ${gameName}`,
        gameId: s.gameId,
        gameName,
        topicId: s.id,
        category: s.category,
        modes,
        rating,
      });
      for (const [qpIdx, qp] of (s.quickPrompts ?? []).entries()) {
        if (qp?.en) {
          pool.push({
            id: `${s.id}-qp-${qpIdx}`,
            title: `${qp.en} (${gameName})`,
            gameId: s.gameId,
            gameName,
            topicId: s.id,
            category: s.category,
            modes,
            rating,
          });
        }
      }
    }
    const matched = pool.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.gameName.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q),
    );
    const items = (matched.length > 0 ? matched : pool).slice(0, 5);
    const suggestions = items.map((i) => i.title);
    res.json({ success: true, data: { suggestions, items } });
  });

  app.get('/api/v1/games/:gameId', async (req, res) => {
    if (await tryProxy(req, res)) return;
    const game = findGame(String(req.params.gameId));
    if (!game) return res.status(404).json({ success: false, error: 'Game not found' });
    const gameSkills = SKILLS.filter((s) => s.gameId === game.id).map((s) => ({
      id: s.id,
      gameId: s.gameId,
      category: s.category,
      boardPos: s.boardPos,
      connectedTo: s.connectedTo,
      code: s.code,
      title: s.title,
      subtitle: s.subtitle,
      difficulty: s.difficulty,
      durationSec: s.durationSec,
      summary: s.summary,
    }));
    return res.json({ success: true, data: { game, skills: gameSkills } });
  });

  app.get('/api/v1/coach/:gameId/topics/:topicId', async (req, res) => {
    if (await tryProxy(req, res)) return;
    const skill = findSkill(String(req.params.gameId), String(req.params.topicId));
    if (!skill) return res.status(404).json({ success: false, error: 'Topic not found' });
    return res.json({
      success: true,
      data: {
        gameId: skill.gameId,
        skillId: skill.id,
        summary: skill.summary,
        coachingSteps: skill.coachingSteps,
        quickPrompts: skill.quickPrompts,
        symbolSequence: skill.symbolSequence,
        voiceExplanation: skill.voiceExplanation,
      },
    });
  });

  app.post('/api/v1/coach/:gameId/topics/:topicId', async (req, res) => {
    if (await tryProxy(req, res)) return;
    const lang = resolveLang(req);
    const skill = findSkill(String(req.params.gameId), String(req.params.topicId));
    const prompt = String(req.body?.prompt ?? '').trim();
    if (!prompt) return res.status(400).json({ ok: false, error: 'Prompt is required.' });
    const stepHint = skill?.coachingSteps[0]?.detail[lang];
    const reply =
      lang === 'fa'
        ? stepHint
          ? `بر اساس تمرین ${skill?.title.fa}: ${stepHint} همچنین زمان‌بندی حرکت بعدی را با تیم هماهنگ نگه دارید.`
          : 'بر اساس موقعیت فعلی، ابتدا زاویه امن را تثبیت کنید و سپس با زمان‌بندی دقیق وارد عمل شوید.'
        : stepHint
          ? `For ${skill?.title.en}: ${stepHint} Keep your spacing disciplined so your teammate can trade immediately.`
          : 'Hold your primary sightline first, sync your utility timing, and commit only once the trade angle is set.';
    return res.json({ ok: true, reply });
  });

  app.get('/api/v1/media/stream/:gameId', async (req, res) => {
    if (await tryProxy(req, res)) return;
    const topicId = String(req.query.topic ?? req.query.topic_id ?? '');
    const skill = findSkill(String(req.params.gameId), topicId);
    if (!skill) return res.status(404).json({ success: false, error: 'Stream not found' });
    res.setHeader('Cache-Control', `public, max-age=${VIDEO_CACHE_TTL_SECONDS}`);
    return res.json({
      success: true,
      data: {
        gameId: skill.gameId,
        skillId: skill.id,
        ttlSeconds: VIDEO_CACHE_TTL_SECONDS,
        video: {
          title: skill.title.en,
          durationSec: skill.durationSec,
          chapters: skill.chapters,
          useTacticalProjection: true,
        },
      },
    });
  });

  app.get('/api/v1/stage/:gameId', async (req, res) => {
    if (await tryProxy(req, res)) return;
    const topicId = String(req.query.topic ?? req.query.topic_id ?? '');
    const skill = findSkill(String(req.params.gameId), topicId);
    if (!skill || !skill.stageCommand) return res.status(404).json({ success: false, error: 'Stage not found' });
    return res.json({
      success: true,
      data: { gameId: skill.gameId, skillId: skill.id, stageCommand: skill.stageCommand },
    });
  });

  app.get('/api/v1/gamepad/:gameId', async (req, res) => {
    if (await tryProxy(req, res)) return;
    const topicId = String(req.query.topic ?? req.query.topic_id ?? '');
    const skill = findSkill(String(req.params.gameId), topicId);
    if (!skill) return res.status(404).json({ success: false, error: 'Gamepad guide not found' });
    return res.json({
      success: true,
      data: {
        gameId: skill.gameId,
        skillId: skill.id,
        sequences: skill.controllerSequences,
        models: {
          ps5: { deviceGlbUrl: '/models/ps5-dualsense.glb' },
          xbox: { deviceGlbUrl: '/models/xbox-controller.glb' },
        },
      },
    });
  });

  app.get('/api/v1/ava/:gameId', async (req, res) => {
    if (await tryProxy(req, res)) return;
    const game = findGame(String(req.params.gameId)) ?? GAMES[0];
    const voiceActive = String(req.query.voice ?? 'false').toLowerCase() === 'true';
    const anim = voiceActive ? 'speaking' : String(req.query.animation ?? 'idle');
    return res.json({
      success: true,
      data: {
        game_id: game.id,
        style_key: game.styleKey,
        glb_url: game.glbUrl,
        animation_state: anim,
        voice_name: game.voiceName,
        persona_tone: game.personaTone,
      },
    });
  });

  app.post('/api/v1/media/analyze', async (req, res) => {
    if (await tryProxy(req, res)) return;
    const question = String(req.body?.question ?? '');
    const fileName = String(req.body?.file_name ?? '');
    const hintGameId = typeof req.body?.hint_game_id === 'string' ? req.body.hint_game_id : undefined;
    const { game, skill } = detectGameFromText(`${question} ${fileName}`, hintGameId);

    return res.json({
      success: true,
      data: {
        ok: true,
        game_id: game.id,
        game,
        topic_id: skill.id,
        code: skill.code,
        title: skill.title,
        subtitle: skill.subtitle,
        difficulty: skill.difficulty,
        duration_sec: skill.durationSec,
        summary: skill.summary,
        platform: game.id === 'uncharted-4' ? 'ps5' : game.id === 'cs2' ? 'pc' : 'ps5',
        coachingSteps: skill.coachingSteps,
        quickPrompts: skill.quickPrompts,
        symbolSequence: skill.symbolSequence,
        voiceExplanation: skill.voiceExplanation,
        stageCommand: skill.stageCommand,
        stream_url: skill.videoUrl,
        ttl_seconds: VIDEO_CACHE_TTL_SECONDS,
      },
    });
  });
}
