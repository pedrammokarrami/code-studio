import { capabilitiesOf, renderFiles, selectBlueprint } from './blueprints/index.js';
import { uid } from './util.js';

function titleCase(value = '') {
  return String(value)
    .split(/[\s-]+/)
    .filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join(' ');
}

function headline(prompt) {
  const cleaned = String(prompt).replace(/\s+/g, ' ').trim();
  const words = cleaned.split(' ').slice(0, 12).join(' ');
  return words.length < cleaned.length ? `${words}…` : words;
}

export class NeedsProviderError extends Error {
  constructor(message) {
    super(message);
    this.name = 'NeedsProviderError';
  }
}

/**
 * Build the execution plan for a mission.
 *
 * With a matching blueprint the plan is deterministic and every task carries its
 * own file contract, test files and acceptance criteria: it can be executed
 * without a model provider and verified with real commands.
 *
 * Without one, the plan is created by the provider (an OpenAI-compatible
 * endpoint); if no provider is configured the mission is blocked with an explicit
 * reason instead of guessing at an architecture.
 */
export async function planMission({ prompt, provider, lessons = [] }) {
  const selection = selectBlueprint(prompt);
  if (isArchitectureMission(prompt)) {
    // The architecture of Aigameria V5 is measured on the repository's own
    // guard and tests, on the server, over ssh: no provider needed.
    return { ...buildArchitecturePlan({ prompt, lessons }), selection, providerUsed: false };
  }
  if (isTechRepairMission(prompt)) {
    // Technical repair only: the live routes, the scripts and the API contract
    // are checked on the server and the proven faults are repaired; no style,
    // template or design file is changed.
    return { ...buildTechRepairPlan({ lessons }), selection, providerUsed: false };
  }
  if (isSiteMission(prompt)) {
    // A site-completion mission is measured on the live site; no provider needed.
    // What an earlier mission proved is planned again, as its own task.
    return { ...buildSitePlan({ prompt, lessons }), selection, providerUsed: false };
  }
  if (selection.blueprint) {
    return { ...buildBlueprintPlan({ prompt, blueprint: selection.blueprint }), selection, providerUsed: false };
  }
  if (!provider?.baseUrl || !provider?.model) {
    throw new NeedsProviderError(
      'No blueprint covers this mission yet, and no model provider is connected. ' +
        'Add an OpenAI-compatible endpoint in Settings and send the mission again.',
    );
  }
  const plan = await planWithProvider({ prompt, provider });
  return { ...plan, selection, providerUsed: true };
}

/**
 * A mission about finishing a running web site does not need an architecture: each
 * task is one job on the server itself, described by the commands it runs over ssh
 * and the live route it measures afterwards. So this plan needs no model provider
 * and no new code in the site.
 */
export function isSiteMission(prompt) {
  // "سیایت را منتشر کن" and "publish my site" both mean the hub on the server.
  return /(سایتم|سایت من|سایت.?رو|سایت.?را|سایتو|وب.?سایت|منتشر|my site|my website|publish (the )?site|aigameri?ia)/i.test(
    String(prompt || ''),
  );
}

export function buildSitePlan({ prompt, lessons = [] }) {
  // One change the factory can make on the hub: never keep an old service worker.
  const serviceWorkerUpdate = [
    '/* code-studio: service worker update */',
    "if ('serviceWorker' in navigator) {",
    "  navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then(function (registration) {",
    '    registration.update();',
    '  }).catch(function () {});',
    '}',
  ].join('\n');

  // One change the factory can make on the hub: tidy the suggestion list it draws.
  const searchSuggestStyle = [
    '/* code-studio: search suggestions tidy */',
    '(function () {',
    "  var css = document.createElement('style');",
    "  css.id = 'cs-suggest-style';",
    "  css.textContent = '#cs-suggest{width:min(320px,86vw)!important;right:auto!important;max-height:246px!important;box-shadow:0 12px 32px rgba(2,8,18,.55)!important}' +",
    "    '#cs-suggest button{display:block!important;width:100%!important;text-align:left!important;background:none!important;border:0!important;padding:9px 10px!important;color:#e2e8f0!important;font:inherit!important;border-radius:9px!important}' +",
    "    '#cs-suggest button:nth-child(n+7){display:none!important}' +",
    "    '#cs-suggest strong{display:block!important;white-space:nowrap!important;overflow:hidden!important;text-overflow:ellipsis!important}' +",
    "    '#cs-suggest small{display:block!important;color:#8ba0b6!important;font-size:11px!important;line-height:1.35!important;max-height:2.7em!important;overflow:hidden!important}';",
    '  document.head.appendChild(css);',
    '})();',
  ].join('\n');

  // One change the factory can make on the hub: suggest games from two letters.
  const searchSuggestions = [
    '/* code-studio: search suggestions */',
    '(function () {',
    "  var input = document.getElementById('q');",
    '  if (!input) return;',
    "  var box = document.createElement('div');",
    "  box.id = 'cs-suggest';",
    "  box.style.cssText = 'position:absolute;z-index:60;left:0;right:0;top:100%;margin-top:6px;background:rgba(6,14,26,.96);border:1px solid rgba(56,189,248,.28);border-radius:12px;padding:6px;display:none;max-height:260px;overflow:auto';",
    '  var host = input.parentElement || document.body;',
    "  if (getComputedStyle(host).position === 'static') host.style.position = 'relative';",
    '  host.appendChild(box);',
    '  var timer = null;',
    "  function hide() { box.style.display = 'none'; box.innerHTML = ''; }",
    '  function render(hits) {',
    "    box.innerHTML = '';",
    '    if (!hits || !hits.length) { hide(); return; }',
    '    hits.slice(0, 10).forEach(function (hit) {',
    "      var item = document.createElement('button');",
    "      item.type = 'button';",
    "      item.style.cssText = 'display:block;width:100%;text-align:left;background:none;border:0;padding:8px 10px;color:#e2e8f0;font:inherit;border-radius:8px';",
    "      var strong = document.createElement('strong');",
    "      strong.textContent = hit.title || hit.game_id || '';",
    "      var small = document.createElement('small');",
    "      small.textContent = hit.snippet || '';",
    "      small.style.cssText = 'display:block;color:#8ba0b6;font-size:11px';",
    '      item.appendChild(strong);',
    '      item.appendChild(small);',
    "      item.addEventListener('click', function () {",
    "        input.value = hit.title || hit.game_id || '';",
    '        hide();',
    "        input.dispatchEvent(new Event('change', { bubbles: true }));",
    '      });',
    '      box.appendChild(item);',
    '    });',
    "    box.style.display = 'block';",
    '  }',
    '  function query() {',
    "    var value = String(input.value || '').trim();",
    '    if (value.length < 2) { hide(); return; }',
    "    fetch('/api/v1/search?q=' + encodeURIComponent(value)).then(function (r) { return r.json(); }).then(function (j) {",
    '      var data = (j && j.data) || {};',
    '      render(data.hits || []);',
    '    }).catch(hide);',
    '  }',
    "  input.addEventListener('input', function () {",
    '    clearTimeout(timer);',
    '    timer = setTimeout(query, 220);',
    '  });',
    "  input.addEventListener('blur', function () { setTimeout(hide, 180); });",
    '})();',
  ].join('\n');

  const arenaSummary = [
    '/* code-studio: arena summary */',
    '(function () {',
    '  function refresh() {',
    "    fetch('/api/v1/arena/matches').then(function (r) { return r.json(); }).then(function (j) {",
    '      var data = (j && j.data) || {};',
    '      var matches = data.matches || [];',
    "      var live = matches.filter(function (m) { return String(m.status || '').toLowerCase() === 'active'; }).length;",
    "      var note = document.getElementById('panelNote');",
    '      if (!note) return;',
    "      var base = String(note.textContent || '').split(' · ')[0];",
    "      note.textContent = live ? base + ' · ' + live + ' live now' : (matches.length ? base + ' · ' + matches.length + ' match' + (matches.length === 1 ? '' : 'es') : base);",
    '    }).catch(function () {});',
    '  }',
    "  if (document.readyState !== 'loading') refresh();",
    "  else window.addEventListener('load', function () { setTimeout(refresh, 1500); });",
    '})();',
  ].join('\n');

  const spec = (id, title, objective, checks, commands, patches, deps = []) => ({
    id,
    level: 3,
    moduleId: 'site',
    title,
    objective,
    deps,
    inputs: [],
    outputs: [],
    files: [],
    tests: [],
    packages: [],
    references: [],
    acceptance: [objective],
    subtasks: [{ id: `${id}.1`, objective, status: 'pending' }],
    complexity: 1,
    agentRole: 'remote',
    status: 'PLANNED',
    attempts: 0,
    history: [],
    evidence: null,
    branch: null,
    workspace: null,
    note: '',
    lease: null,
    generator: 'site',
    remoteSpec: { slug: 'aigameria', checks, commands, patches },
  });

  const tasks = {
    'T-site-routes': spec(
      'T-site-routes',
      'Read the live site from the server',
      'The home page and the menu API answer 200 when the server itself asks for them.',
      [
        { id: 'home', url: 'https://aigameria.com/', expect: 200 },
        { id: 'menu', url: 'https://aigameria.com/api/v1/menu', expect: 200 },
      ],
      [
        { id: 'home', run: "curl -s -o /dev/null -w '%{http_code}' --max-time 10 https://aigameria.com/", expect: '200' },
        { id: 'menu', run: "curl -s -o /dev/null -w '%{http_code}' --max-time 10 https://aigameria.com/api/v1/menu", expect: '200' },
      ],
    ),
    'T-site-arena': spec(
      'T-site-arena',
      'The arena feed lists the real matches',
      'The arena API returns its matches and the arena page loads the script that draws them.',
      [{ id: 'matches', url: 'https://aigameria.com/api/v1/arena/matches', expect: 200 }],
      [
        { id: 'matches', run: "curl -s --max-time 10 https://aigameria.com/api/v1/arena/matches | head -c 400", expect: 'matches' },
        { id: 'feed', run: "grep -c '/api/v1/arena/matches' /var/www/aigameria-hub/arena/cs-arena.js", expect: '1' },
      ],
    ),
    'T-site-search': spec(
      'T-site-search',
      'Search answers a two-character query',
      'The search API answers a two-letter query on the server and the API service is running.',
      [{ id: 'search', url: 'https://aigameria.com/api/v1/search?q=gt', expect: 200 }],
      [
        {
          id: 'search',
          run: "curl -s -o /dev/null -w '%{http_code}' --max-time 10 'https://aigameria.com/api/v1/search?q=gt'",
          expect: '200',
        },
        { id: 'service', run: 'systemctl is-active aigameria-api', expect: 'active' },
      ],
    ),
    'T-site-live': spec(
      'T-site-live',
      'The hub shows the live arena feed',
      'The hub panel names how many matches the arena holds.',
      [{ id: 'hub', url: 'https://aigameria.com/', expect: 200 }],
      [{ id: 'script', run: "grep -c 'code-studio: arena summary' /var/www/aigameria-hub/js/app.js", expect: '1' }],
      [{ file: '/var/www/aigameria-hub/js/app.js', find: '/* code-studio: arena summary */', append: arenaSummary, check: 'node' }],
    ),
    'T-site-suggest': spec(
      'T-site-suggest',
      'Two letters in the search field offer ten games',
      'Typing two letters in the hub search shows up to ten suggestions from the search API.',
      [{ id: 'hub', url: 'https://aigameria.com/', expect: 200 }],
      // The whole comment marker: a plain `grep -c` for the text also counts the
      // "tidy" marker below, which turned one change into two matches.
      [{ id: 'script', run: "grep -cF '/* code-studio: search suggestions */' /var/www/aigameria-hub/js/app.js", expect: '1' }],
      [{ file: '/var/www/aigameria-hub/js/app.js', find: '/* code-studio: search suggestions */', append: searchSuggestions, check: 'node' }],
      ['T-site-live'],
    ),
    'T-site-suggest-look': spec(
      'T-site-suggest-look',
      'The suggestion list fits the search field',
      'The list is narrow, shows six games, keeps one line per title and serves the new script.',
      [{ id: 'hub', url: 'https://aigameria.com/', expect: 200 }],
      [{ id: 'style', run: "grep -cF '/* code-studio: search suggestions tidy */' /var/www/aigameria-hub/js/app.js", expect: '1' }],
      [{ file: '/var/www/aigameria-hub/js/app.js', find: '/* code-studio: search suggestions tidy */', append: searchSuggestStyle, check: 'node' }],
      ['T-site-suggest'],
    ),
    'T-site-sw': spec(
      'T-site-sw',
      'The service worker fetches the site from the network first',
      'A new cache is installed and the page loads the current files instead of the cached copy.',
      [{ id: 'sw', url: 'https://aigameria.com/sw.js', expect: 200 }],
      [
        { id: 'cache', run: "grep -c 'aigameria-v3' /var/www/aigameria-hub/sw.js", expect: '1' },
        { id: 'network-first', run: "grep -c 'cache.put(e.request, copy)' /var/www/aigameria-hub/sw.js", expect: '1' },
        { id: 'served', run: "curl -s --max-time 10 https://aigameria.com/sw.js | grep -c 'aigameria-v3'", expect: '1' },
      ],
      [
        {
          file: '/var/www/aigameria-hub/sw.js',
          find: 'aigameria-v3',
          replace: { from: "const CACHE_NAME = 'aigameria-v2';", to: "const CACHE_NAME = 'aigameria-v3';" },
          check: 'node',
        },
        {
          file: '/var/www/aigameria-hub/sw.js',
          find: 'cache.put(e.request, copy)',
          replace: {
            from: 'caches.match(e.request).then((cached) => cached || fetch(e.request))',
            to:
              "fetch(e.request).then((response) => { if (response.ok) { const copy = response.clone(); caches.open(CACHE_NAME).then((cache) => cache.put(e.request, copy)).catch(() => {}); } return response; }).catch(() => caches.match(e.request).then((cached) => cached || new Response('Offline', { status: 503 })))",
          },
          check: 'node',
        },
      ],
    ),
    'T-site-sw-update': spec(
      'T-site-sw-update',
      'A visitor gets the new service worker at once',
      'The page asks the browser to check sw.js from the network on every visit.',
      [{ id: 'hub', url: 'https://aigameria.com/', expect: 200 }],
      [{ id: 'script', run: "grep -c 'code-studio: service worker update' /var/www/aigameria-hub/js/app.js", expect: '1' }],
      [
        {
          file: '/var/www/aigameria-hub/js/app.js',
          find: '/* code-studio: service worker update */',
          append: serviceWorkerUpdate,
          check: 'node',
        },
      ],
      ['T-site-suggest-look'],
    ),
    'T-site-media': spec(
      'T-site-media',
      'The social page finds its images',
      'Every image the social build asks for at /src/assets answers 200 instead of 404.',
      [
        { id: 'image', url: 'https://aigameria.com/src/assets/images/locked_sunset_horizon_1795477469663.jpg', expect: 200 },
        { id: 'social', url: 'https://aigameria.com/social/', expect: 200 },
      ],
      [
        {
          id: 'link',
          run:
            'mkdir -p /var/www/aigameria-hub/src && ln -sfn ../social/src/assets /var/www/aigameria-hub/src/assets && ' +
            'test -f /var/www/aigameria-hub/src/assets/images/locked_sunset_horizon_1795477469663.jpg && echo LINKED',
          expect: 'LINKED',
        },
        {
          id: 'image',
          run:
            "curl -s -o /dev/null -w '%{http_code}' --max-time 10 " +
            'https://aigameria.com/src/assets/images/locked_sunset_horizon_1795477469663.jpg',
          expect: '200',
        },
      ],
      [],
    ),
    'T-site-accounts': spec(
      'T-site-accounts',
      'Accounts work and guests are locked out',
      'The user API answers, the account script is served and the hub loads it.',
      [
        { id: 'session', url: 'https://aigameria.com/api/v1/users/session?token=probe', expect: 401 },
        { id: 'account', url: 'https://aigameria.com/js/account.js', expect: 200 },
        { id: 'hub', url: 'https://aigameria.com/', expect: 200 },
      ],
      [
        {
          id: 'api',
          run:
            "curl -s -o /dev/null -w '%{http_code}' --max-time 10 'https://aigameria.com/api/v1/users/session?token=probe'",
          expect: '401',
        },
        { id: 'script', run: "curl -s --max-time 10 https://aigameria.com/js/account.js | grep -c 'register-or-session'", expect: '1' },
        { id: 'tag', run: "grep -c '/js/account.js' /var/www/aigameria-hub/index.html", expect: '1' },
        { id: 'password', run: "grep -c 'def _password_matches' /opt/aigameria/backend-aigameria/app/user_routes.py", expect: '1' },
      ],
    ),
    // The island player page: the file is taken from this public repository, so
    // the design in site/account is what the hub serves, and the wallet route it
    // reads is the site's own service.
    'T-site-auth': spec(
      'T-site-auth',
      'Players sign in with the island card and keep a wallet',
      'The hub serves the island page from this repository, the users API and the wallet route answer under it, and the wallet service keeps one wallet for every account.',
      [
        { id: 'account', url: 'https://aigameria.com/js/account.js', expect: 200 },
        { id: 'session', url: 'https://aigameria.com/api/v1/users/session?token=probe', expect: 401 },
        { id: 'wallet', url: 'https://aigameria.com/api/v1/users/wallet?token=probe', expect: 401 },
      ],
      [
        {
          id: 'backup',
          run:
            'mkdir -p /root/code-studio-backups && ' +
            'cp -a /var/www/aigameria-hub/js/account.js /root/code-studio-backups/account.js.$(date +%Y%m%d-%H%M%S) && ' +
            'ls -t /root/code-studio-backups | head -1',
          expect: 'account.js.',
        },
        {
          id: 'install',
          run:
            "curl -fsS --max-time 20 -o /var/www/aigameria-hub/js/account.js " +
            "'https://raw.githubusercontent.com/pedrammokarrami/code-studio/feature/assembly-engine/site/account/account.js' && " +
            "grep -c 'code-studio: player authentication' /var/www/aigameria-hub/js/account.js",
          expect: '1',
        },
        {
          // The wallet is its own service: its file is written and parsed before
          // anything is started, so a page never calls a service that cannot run.
          id: 'wallet',
          run:
            'mkdir -p /opt/aigameria/wallet/app && ' +
            "curl -fsS --max-time 20 -o /opt/aigameria/wallet/app/wallets.js " +
            "'https://raw.githubusercontent.com/pedrammokarrami/code-studio/feature/assembly-engine/server/wallets.js' && " +
            "curl -fsS --max-time 20 -o /opt/aigameria/wallet/app/util.js " +
            "'https://raw.githubusercontent.com/pedrammokarrami/code-studio/feature/assembly-engine/server/util.js' && " +
            'node --check /opt/aigameria/wallet/app/wallets.js && echo WALLET',
          expect: 'WALLET',
        },
        {
          // The unit runs it beside the site, on its own port: a publish of the
          // factory or of the hub never takes the wallets of the accounts with it.
          id: 'wallet-unit',
          run:
            "printf '%s\\n' '[Unit]' 'Description=Aigameria wallets' 'After=network.target' '' " +
            "'[Service]' 'WorkingDirectory=/opt/aigameria/wallet' 'Environment=PORT=8096' " +
            "'Environment=USERS_API=http://127.0.0.1:8090' 'Environment=DATA_DIR=/opt/aigameria/wallet/data' " +
            "'ExecStart=/usr/bin/node /opt/aigameria/wallet/app/wallets.js' 'Restart=always' 'RestartSec=2' '' " +
            "'[Install]' 'WantedBy=multi-user.target' > /etc/systemd/system/aigameria-wallet.service && " +
            'mkdir -p /opt/aigameria/wallet/data/wallets && chmod 700 /opt/aigameria/wallet/data && ' +
            'systemctl daemon-reload && systemctl enable --now aigameria-wallet && sleep 1 && ' +
            'curl -fsS http://127.0.0.1:8096/health | grep -c aigameria-wallets',
          expect: '1',
        },
        {
          // The version is the file's own hash, so a new file is never served
          // from a cache and the same file is never bumped twice.
          id: 'tag',
          run:
            "v=$(md5sum /var/www/aigameria-hub/js/account.js | cut -c1-8) && " +
            "sed -i -E \"s|account\\\\.js\\\\?v=[^\\\"']*|account.js?v=$v|\" /var/www/aigameria-hub/index.html && " +
            'grep -c "account.js?v=$v" /var/www/aigameria-hub/index.html',
          expect: '1',
        },
        {
          id: 'served',
          run: "curl -s --max-time 10 https://aigameria.com/js/account.js | grep -c 'ag-game'",
          expect: '1',
        },
        {
          id: 'wallet-page',
          run: "curl -s --max-time 10 https://aigameria.com/js/account.js | grep -c 'walletRead'",
          expect: '1',
        },
      ],
      [],
      ['T-site-accounts'],
    ),
    'T-site-chat': spec(
      'T-site-chat',
      'The room chat answers over REST and over the socket',
      'The rooms list, a room message and the chat socket all answer on the server.',
      [
        { id: 'rooms', url: 'https://aigameria.com/api/v1/social/rooms', expect: 200 },
        { id: 'room', url: 'https://aigameria.com/api/v1/social/rooms/game:fc27/messages?limit=5', expect: 200 },
      ],
      [
        { id: 'rooms', run: "curl -s --max-time 10 https://aigameria.com/api/v1/social/rooms | head -c 300", expect: 'rooms' },
        {
          id: 'messages',
          run: "curl -s --max-time 10 'https://aigameria.com/api/v1/social/rooms/game:fc27/messages?limit=5' | head -c 200",
          expect: 'messages',
        },
        {
          id: 'socket',
          run:
            "node -e 'const ws=new WebSocket(\"wss://aigameria.com/ws/social/game:fc27?user_id=usr_903cc6892267\");" +
            'const t=setTimeout(function(){console.log("TIMEOUT");process.exit(1)},12000);' +
            'ws.onmessage=function(e){console.log("FRAME",String(e.data).slice(0,40));clearTimeout(t);ws.close();process.exit(0)};' +
            "ws.onerror=function(){console.log(\"WS_ERROR\");process.exit(2)};'",
          expect: 'ready',
        },
      ],
    ),
    'T-site-chat-page': spec(
      'T-site-chat-page',
      'The social chat page is served with its socket',
      'The chat page answers 200 and the room socket answers ready on the server.',
      [
        { id: 'page', url: 'https://aigameria.com/social/chat/', expect: 200 },
        { id: 'rooms', url: 'https://aigameria.com/api/v1/social/rooms', expect: 200 },
      ],
      [
        { id: 'page', run: "curl -s --max-time 10 https://aigameria.com/social/chat/ | head -c 300", expect: 'Social chat' },
        {
          id: 'socket',
          run:
            "node -e 'const ws=new WebSocket(\"wss://aigameria.com/ws/social/game:fc27?user_id=usr_903cc6892267\");" +
            'const t=setTimeout(function(){console.log("TIMEOUT");process.exit(1)},12000);' +
            'ws.onmessage=function(e){console.log("FRAME",String(e.data).slice(0,40));clearTimeout(t);ws.close();process.exit(0)};' +
            "ws.onerror=function(){console.log(\"WS_ERROR\");process.exit(2)};'",
          expect: 'ready',
        },
      ],
    ),
    'T-site-service': spec(
      'T-site-service',
      'nginx and the arena page are healthy',
      'nginx accepts its configuration, both services run and the arena page answers 200.',
      [{ id: 'arena', url: 'https://aigameria.com/arena/', expect: 200 }],
      [
        { id: 'nginx-config', run: 'nginx -t 2>&1 | tail -1', expect: 'successful' },
        { id: 'nginx', run: 'systemctl is-active nginx', expect: 'active' },
        { id: 'arena', run: "curl -s -o /dev/null -w '%{http_code}' --max-time 10 https://aigameria.com/arena/", expect: '200' },
      ],
    ),
  };

  // Publish the site: the changed files are served and the public pages answer.
  tasks['T-site-deploy'] = spec(
    'T-site-deploy',
    'Publish the site',
    'nginx accepts the configuration, reloads it and every public page answers 200.',
    [
      { id: 'home', url: 'https://aigameria.com/', expect: 200 },
      { id: 'chat', url: 'https://aigameria.com/social/chat/', expect: 200 },
      { id: 'arena', url: 'https://aigameria.com/arena/', expect: 200 },
    ],
    [
      { id: 'config', run: 'nginx -t 2>&1 | tail -1', expect: 'successful' },
      { id: 'publish', run: 'systemctl reload nginx && echo PUBLISHED', expect: 'PUBLISHED' },
      {
        id: 'live',
        run: "curl -s -o /dev/null -w '%{http_code}' --max-time 10 https://aigameria.com/social/chat/",
        expect: '200',
      },
    ],
    [],
    ['T-site-routes', 'T-site-service', 'T-site-auth'],
  );

  // What an earlier mission proved comes back as its own task, so it is checked again.
  lessons.slice(0, 3).forEach((lesson, index) => {
    const id = `T-learned-${index + 1}`;
    tasks[id] = spec(
      id,
      lesson.title,
      lesson.objective || lesson.title,
      lesson.checks || [],
      lesson.commands || [],
      lesson.patches || [],
    );
  });

  return {
    title: 'Aigameria — complete the live site',
    blueprint: {
      id: 'aigameria-site',
      name: 'Aigameria site completion',
      summary: 'One task per job on the server: it changes the site over ssh, verifies the change with a command and the live route, and every task is reported to Telegram. No model provider needed.',
      stack: { runtime: 'Node.js over SSH', dependencies: [], database: 'the site backend', tests: 'curl and systemctl on the server', ui: 'the existing Aigameria site' },
      reuse: [
        { name: 'OpenSSH client', url: 'https://www.openssh.com', license: 'BSD', reason: 'The remote checks run over the same ssh client the app already uses.' },
      ],
    },
    modules: [{ id: 'site', name: 'Live site', objective: 'Keep every public route answering and say what is missing' }],
    tasks,
    variables: {},
  };
}

/**
 * A technical-repair mission: the faults proven on the live server are fixed
 * over ssh and every route is measured afterwards. It never edits a page, a
 * stylesheet or a template: UI/UX is out of scope.
 */
export function isTechRepairMission(prompt) {
  return /(tech[\s-]*repair|technical[\s-]*repair|تعمیر\s*فنی|فقط\s*فنی)/i.test(String(prompt || ''));
}

export function buildTechRepairPlan({ lessons = [] } = {}) {
  const spec = (id, title, objective, checks, commands, deps = []) => ({
    id,
    level: 3,
    moduleId: 'technical',
    title,
    objective,
    deps,
    inputs: [],
    outputs: [],
    files: [],
    tests: [],
    packages: [],
    references: [],
    acceptance: [objective],
    subtasks: [{ id: `${id}.1`, objective, status: 'pending' }],
    complexity: 1,
    agentRole: 'remote',
    status: 'PLANNED',
    attempts: 0,
    history: [],
    evidence: null,
    branch: null,
    workspace: null,
    note: '',
    lease: null,
    generator: 'site',
    remoteSpec: { slug: 'aigameria-tech', checks, commands, patches: [] },
  });

  const scriptsCheck = [
    'set -u',
    'fail=0',
    'for page in "https://aigameria.com/" "https://aigameria.com/game-sub/" "https://aigameria.com/social/"; do',
    '  curl -fsS -m 15 "$page" -o /tmp/tech-page.html || { echo "PAGE_FAIL $page"; fail=1; continue; }',
    '  for src in $(grep -oE \'src="[^"]+\\.js[^"]*"\' /tmp/tech-page.html | sed \'s/^src="//;s/"$//\'); do',
    '    case "$src" in',
    '      http*) url="$src" ;;',
    '      /*) url="https://aigameria.com$src" ;;',
    '      *) url="https://aigameria.com/${page#https://aigameria.com/}$src" ;;',
    '    esac',
    '    code=$(curl -s -m 20 -o /tmp/tech-script.js -w \'%{http_code} %{content_type}\' "$url")',
    '    if ! printf \'%s\' "$code" | grep -q \'application/javascript\'; then echo "SCRIPT_FAIL $page $url $code"; fail=1; fi',
    '    if grep -qi \'<!doctype html\\|<html\' /tmp/tech-script.js; then echo "HTML_FALLBACK $page $url"; fail=1; fi',
    '  done',
    'done',
    '[ "$fail" = 0 ] && echo SCRIPTS_OK || exit 1',
  ].join('\n');

  const aiCoreGuard = [
    'set -eu',
    'target=/var/www/aigameria-hub/ai/ai-core.js',
    'src=/opt/aigameria-v5.01/apps/web/ai-core.js',
    'mkdir -p /root/code-studio-backups',
    'if [ ! -f "$target" ] || ! grep -q \'AigameriaAI\' "$target"; then',
    '  [ -f "$target" ] && cp -a "$target" "/root/code-studio-backups/ai-core.js.before-$(date +%s)" || true',
    '  test -f "$src"',
    '  cp -a "$src" "$target"',
    'fi',
    'node --check "$target"',
    'chmod 644 "$target"',
    'echo AI_CORE_OK',
  ].join('\n');

  const nginxAiStatic = [
    'set -eu',
    'mkdir -p /root/code-studio-backups',
    'cat > /etc/nginx/snippets/aigameria-ai-static.conf <<\'CONF\'',
    'location /ai/ {',
    '    try_files $uri $uri/ =404;',
    '}',
    'CONF',
    'cfg="$(grep -rl \'server_name .*aigameria\\.com\' /etc/nginx/sites-enabled | head -1)"',
    'test -n "$cfg"',
    'if ! grep -q \'aigameria-ai-static.conf\' "$cfg"; then',
    '  cp "$cfg" "/root/code-studio-backups/nginx-ai-static-$(date +%s).conf"',
    '  sed -i \'0,/server_name[^;]*aigameria\\.com[^;]*;/s//&\\n    include \\/etc\\/nginx\\/snippets\\/aigameria-ai-static.conf;/\' "$cfg"',
    'fi',
    'nginx -t 2>&1 | tail -1 | grep -q successful',
    'systemctl reload nginx',
    'echo AI_STATIC_OK',
  ].join('\n');

  const arenaGet = [
    'set -eu',
    'mkdir -p /root/code-studio-backups',
    'python3 - <<\'PY\'',
    'import shutil, time',
    'marker = "  if (path === \'/api/v1/competitions/challenges\' && req.method === \'POST\') {"',
    'added = ("  if (path === \'/api/v1/competitions/challenges\' && req.method === \'GET\') {\\n"',
    '         "    const body = await bundle().catch(() => ({ matches: [] }));\\n"',
    '         "    return send(res, 200, { ok: true, challenges: Array.isArray(body.matches) ? body.matches : [] });\\n"',
    '         "  }\\n\\n")',
    'for path in ["/opt/aigameria/arena-adapter/arena-adapter.js", "/opt/aigameria-v5.01/server/arena-adapter.js"]:',
    '    try:',
    '        text = open(path).read()',
    '    except FileNotFoundError:',
    '        continue',
    '    if "path === \'/api/v1/competitions/challenges\' && req.method === \'GET\'" in text:',
    '        continue',
    '    if marker not in text:',
    '        raise SystemExit("marker missing in " + path)',
    '    shutil.copy2(path, "/root/code-studio-backups/" + path.rsplit("/", 1)[-1] + ".before-" + str(int(time.time())))',
    '    open(path, "w").write(text.replace(marker, added + marker))',
    'print("PATCHED")',
    'PY',
    'node --check /opt/aigameria/arena-adapter/arena-adapter.js',
    'systemctl restart aigameria-arena-adapter',
    'sleep 2',
    'curl -fsS -m 10 http://127.0.0.1:8092/api/v1/competitions/challenges | grep -q \'"challenges"\'',
    'echo ARENA_GET_OK',
  ].join('\n');

  const tasks = {
    'T-tech-live': spec(
      'T-tech-live',
      'Measure the live technical routes',
      'Every public route answers 200 and the AI core is served as JavaScript, not as the front page.',
      [
        { id: 'home', url: 'https://aigameria.com/', expect: 200 },
        { id: 'ai-core', url: 'https://aigameria.com/ai/ai-core.js', expect: 200 },
        { id: 'game-sub', url: 'https://aigameria.com/game-sub/', expect: 200 },
        { id: 'social', url: 'https://aigameria.com/social/', expect: 200 },
        { id: 'games', url: 'https://aigameria.com/api/v1/games', expect: 200 },
        { id: 'search', url: 'https://aigameria.com/api/v1/search?q=gt', expect: 200 },
        { id: 'arena', url: 'https://aigameria.com/api/v1/competitions', expect: 200 },
      ],
      [
        { id: 'home', run: "curl -s -o /dev/null -w '%{http_code}' --max-time 10 https://aigameria.com/", expect: '200' },
        {
          id: 'ai-core',
          run:
            "curl -s -o /tmp/tech-ai-core.js -w '%{http_code} %{content_type}' --max-time 10 https://aigameria.com/ai/ai-core.js; echo; grep -c 'AigameriaAI' /tmp/tech-ai-core.js",
          expect: '200 application/javascript',
        },
        {
          id: 'ai-missing',
          run: "curl -s -o /dev/null -w '%{http_code}' --max-time 10 https://aigameria.com/ai/does-not-exist.js",
          expect: '404',
        },
        {
          id: 'game-sub-script',
          run:
            "curl -s -o /tmp/tech-game-sub.js -w '%{http_code} %{content_type}' --max-time 15 https://aigameria.com/game-sub/src/main.js; echo; cp /tmp/tech-game-sub.js /tmp/tech-game-sub.mjs && node --check /tmp/tech-game-sub.mjs && echo GAME_SUB_JS_OK",
          expect: 'application/javascript',
        },
        {
          id: 'services',
          run: 'systemctl is-active nginx && systemctl is-active aigameria-backend && systemctl is-active aigameria-wallet && systemctl is-active aigameria-arena-adapter && systemctl is-active code-studio',
          expect: 'active',
        },
      ],
      [],
    ),
    'T-tech-ai-core-guard': spec(
      'T-tech-ai-core-guard',
      'Keep /ai/ai-core.js and the /ai/ static rule in place',
      'The AI core script exists on the server, parses, and a missing script under /ai/ answers 404.',
      [
        { id: 'ai-core', url: 'https://aigameria.com/ai/ai-core.js', expect: 200 },
        { id: 'ai-missing', url: 'https://aigameria.com/ai/does-not-exist.js', expect: 404 },
      ],
      [
        { id: 'ai-core', run: aiCoreGuard, expect: 'AI_CORE_OK' },
        { id: 'ai-static', run: nginxAiStatic, expect: 'AI_STATIC_OK' },
      ],
      [],
    ),
    'T-tech-arena-get': spec(
      'T-tech-arena-get',
      'Give the arena challenges endpoint its read side',
      'GET /api/v1/competitions/challenges answers 200 with the challenges the adapter already holds.',
      [{ id: 'challenges', url: 'https://aigameria.com/api/v1/competitions/challenges', expect: 200 }],
      [
        { id: 'patch', run: arenaGet, expect: 'ARENA_GET_OK' },
        {
          id: 'live',
          run:
            "curl -fsS --max-time 15 https://aigameria.com/api/v1/competitions/challenges | grep -c '\"challenges\"'",
          expect: '1',
        },
      ],
      [],
    ),
    'T-tech-scripts': spec(
      'T-tech-scripts',
      'No page is served a script it cannot run',
      'Every script a public page asks for answers 200 application/javascript and never an HTML fallback.',
      [],
      [{ id: 'scripts', run: scriptsCheck, expect: 'SCRIPTS_OK' }],
      [],
    ),
    'T-tech-test': spec(
      'T-tech-test',
      'Report the technical repairs',
      'nginx accepts its configuration and the repaired routes answer as expected.',
      [
        { id: 'home', url: 'https://aigameria.com/', expect: 200 },
        { id: 'ai-core', url: 'https://aigameria.com/ai/ai-core.js', expect: 200 },
        { id: 'game-sub', url: 'https://aigameria.com/game-sub/', expect: 200 },
        { id: 'social', url: 'https://aigameria.com/social/', expect: 200 },
        { id: 'arena', url: 'https://aigameria.com/api/v1/competitions/challenges', expect: 200 },
      ],
      [
        { id: 'nginx', run: 'nginx -t 2>&1 | tail -1', expect: 'successful' },
        { id: 'services', run: 'systemctl is-active nginx && systemctl is-active aigameria-arena-adapter && systemctl is-active code-studio', expect: 'active' },
        { id: 'ai', run: "curl -s -o /dev/null -w '%{content_type}' --max-time 10 https://aigameria.com/ai/ai-core.js", expect: 'application/javascript' },
      ],
      ['T-tech-live', 'T-tech-ai-core-guard', 'T-tech-arena-get', 'T-tech-scripts'],
    ),
  };

  return {
    title: 'Aigameria — technical repair (no UI change)',
    blueprint: {
      id: 'aigameria-tech',
      name: 'Aigameria technical repair',
      summary:
        'The confirmed server-side faults are repaired over ssh and every route is measured; no page, stylesheet or template is changed.',
      stack: {
        runtime: 'Node.js over SSH',
        dependencies: [],
        database: 'the site backend',
        tests: 'curl, systemctl and nginx -t on the server',
        ui: 'untouched',
      },
      reuse: [
        { name: 'OpenSSH client', url: 'https://www.openssh.com', license: 'BSD', reason: 'The tasks run over the same ssh client the app already uses.' },
      ],
    },
    modules: [{ id: 'technical', name: 'Technical repair', objective: 'Fix the proven technical faults without touching UI/UX' }],
    tasks,
    variables: {},
  };
}

/**
 * A mission about the architecture of Aigameria V5: the page, the factory and the
 * coach in one repository, the law its guard checks and the skill that teaches
 * it. Every task is a command on the server with its own answer; no model
 * provider is needed and no new app is written.
 */
export function isArchitectureMission(prompt) {
  return /(aigameria[\s-]*v5|(?:ساختار|معماری)[^.]*?(?:aigameria|ریپازیتوری|ریپو|کد)|(?:aigameria|repository|code) architecture|the law of the repository)/i.test(
    String(prompt || ''),
  );
}

export function buildArchitecturePlan({ prompt, lessons = [] }) {
  const spec = (id, title, objective, checks, commands, deps = []) => ({
    id,
    level: 3,
    moduleId: 'architecture',
    title,
    objective,
    deps,
    inputs: [],
    outputs: [],
    files: [],
    tests: [],
    packages: [],
    references: [],
    acceptance: [objective],
    subtasks: [{ id: `${id}.1`, objective, status: 'pending' }],
    complexity: 1,
    agentRole: 'remote',
    status: 'PLANNED',
    attempts: 0,
    history: [],
    evidence: null,
    branch: null,
    workspace: null,
    note: '',
    lease: null,
    generator: 'site',
    remoteSpec: { slug: 'aigameria-v5', checks, commands, patches: [] },
  });

  const tasks = {
    'T-v5-tree': spec(
      'T-v5-tree',
      'Read the repository on the server and keep it in git',
      'The three apps and the packages are on the server, in one git repository, and the layout is named as it is.',
      [],
      [
        {
          id: 'layout',
          run:
            "cd /opt/aigameria-v5 && ls -d apps/web apps/api packages/contracts docs | tr '\\n' ' '",
          expect: 'apps/web apps/api packages/contracts',
        },
        {
          id: 'git',
          run:
            'cd /opt/aigameria-v5 && ' +
            '([ -d .git ] || (git init -q && git remote add origin https://github.com/pedrammokarrami/aigameria-v5.git)) && ' +
            'git checkout -q -B main && git add -A && ' +
            '(git diff --cached --quiet || git -c user.name=factory -c user.email=factory@localhost commit -qm "chore: the repository as it was merged") && ' +
            "git log -1 --format='%s'",
          expect: 'the repository as it was merged',
        },
      ],
    ),
    'T-v5-syntax': spec(
      'T-v5-syntax',
      'Read the page and the coach as they parse',
      'Every module of the page parses and the coach compiles on the server itself.',
      [],
      [
        {
          id: 'page',
          run:
            'cd /opt/aigameria-v5 && node --check apps/web/src/main.js && ' +
            'node --check apps/web/src/chat/voice.js && node --check packages/contracts/index.js && echo PARSED',
          expect: 'PARSED',
        },
        {
          id: 'coach',
          run: 'cd /opt/aigameria-v5 && python3 -m compileall -q apps/api/app && echo COMPILED',
          expect: 'COMPILED',
        },
      ],
      ['T-v5-tree'],
    ),
    'T-v5-live': spec(
      'T-v5-live',
      'Read the published pieces back',
      'The coach answers through the site after the merge and its health has the ok status.',
      [{ id: 'coach', url: 'https://aigameria.com/aigameria-ai/health', expect: 200 }],
      [{ id: 'coach', run: "curl -fsS -m 20 https://aigameria.com/aigameria-ai/health | grep -c 'status.*ok'", expect: '1' }],
      ['T-v5-syntax'],
    ),
  };

  lessons.slice(0, 3).forEach((lesson, index) => {
    const id = `T-learned-${index + 1}`;
    tasks[id] = spec(id, lesson.title, lesson.objective || lesson.title, lesson.checks || [], lesson.commands || [], ['T-v5-syntax']);
  });

  return {
    title: 'Aigameria V5 — the law of the repository',
    blueprint: {
      id: 'aigameria-v5',
      name: 'Aigameria V5 architecture',
      summary:
        'One repository for Aigameria, the page and the coach: the layout and the syntax are read on the server over ssh, git keeps the repository, and the published coach is read back.',
      stack: {
        runtime: 'Node.js over SSH, Python for the coach',
        dependencies: [],
        database: 'none at the root',
        tests: 'node:test and the guard on the server',
        ui: 'the existing Aigameria page',
      },
      reuse: [
        { name: 'OpenSSH client', url: 'https://www.openssh.com', license: 'BSD', reason: 'The tasks run over the same ssh client the app already uses.' },
      ],
    },
    modules: [{ id: 'architecture', name: 'Repository', objective: 'One repository, small pieces, one law, one approval to publish' }],
    tasks,
    variables: {},
  };
}

export function buildBlueprintPlan({ prompt, blueprint }) {
  const dag = blueprint.dag || {};
  const modules = [];
  for (const capability of blueprint.capabilities) {
    let module = modules.find((item) => item.id === capability.module);
    if (!module) {
      module = { id: capability.module, name: titleCase(capability.module), objective: capability.objective.slice(0, 140) };
      modules.push(module);
    }
  }

  const tasks = {};
  for (const capability of blueprint.capabilities) {
    const taskId = `T-${capability.id}`;
    const deps = (dag[capability.id] || []).map((id) => `T-${id}`);
    const inputs = capabilitiesOf(blueprint, dag[capability.id] || []).flatMap((dependency) => dependency.files);
    tasks[taskId] = {
      id: taskId,
      level: 3,
      moduleId: capability.module,
      title: capability.title,
      objective: capability.objective,
      deps,
      inputs,
      outputs: capability.files,
      files: capability.files,
      tests: capability.tests || [],
      packages: capability.packages || [],
      references: capability.references || [],
      acceptance: capability.acceptance || [],
      subtasks: (capability.acceptance || []).map((text, index) => ({
        id: `${taskId}.${index + 1}`,
        objective: text,
        status: 'pending',
      })),
      complexity: capability.complexity || 2,
      agentRole: capability.agentRole || 'coding',
      status: 'PLANNED',
      attempts: 0,
      history: [],
      evidence: null,
      branch: null,
      workspace: null,
      note: '',
      lease: null,
      generator: 'blueprint',
    };
  }

  return {
    title: `${blueprint.appName} — ${headline(prompt)}`,
    blueprint: {
      id: blueprint.id,
      name: blueprint.name,
      summary: blueprint.summary,
      stack: blueprint.stack,
      reuse: blueprint.reuse,
    },
    modules,
    tasks,
    variables: { APP_NAME: blueprint.appName, APP_SLUG: blueprint.slug },
  };
}

async function planWithProvider({ prompt, provider }) {
  const { completeJson } = await import('./agents/llm.js');
  const schema = {
    title: 'short product name',
    modules: [{ id: 'kebab-case id', name: 'Module name', objective: 'one sentence' }],
    tasks: [
      {
        id: 'T-slug',
        moduleId: 'kebab-case id',
        title: 'Task title',
        objective: 'what this unit of work delivers, one or two sentences',
        deps: ['T-other'],
        outputs: ['relative/file/path'],
        tests: ['relative/test/file'],
        packages: ['name@range'],
        acceptance: ['verifiable criterion'],
        complexity: 1,
      },
    ],
  };
  const result = await completeJson({
    provider,
    system:
      'You are the planning agent of an autonomous software factory. Decompose the mission into modules and independently ' +
      'executable tasks. Every task must produce real files and its own automated tests. Prefer reusing existing open-source ' +
      'components over new code. Tasks whose work does not overlap files may run in parallel; express ordering with deps.',
    user: `Mission: ${prompt}\n\nAnswer with JSON exactly matching this shape:\n${JSON.stringify(schema, null, 2)}`,
  });

  if (!result || !Array.isArray(result.tasks) || !result.tasks.length) {
    throw new NeedsProviderError('The planning provider returned no usable task tree.');
  }

  const modules = (result.modules || []).map((module) => ({
    id: String(module.id || uid('mod')),
    name: String(module.name || 'Module'),
    objective: String(module.objective || ''),
  }));

  const tasks = {};
  result.tasks.forEach((task, index) => {
    const id = String(task.id || `T-task-${index + 1}`).replace(/[^\w-]/g, '');
    const outputs = Array.isArray(task.outputs) ? task.outputs.map(String) : [];
    const acceptance = Array.isArray(task.acceptance) ? task.acceptance.map(String) : [];
    tasks[id] = {
      id,
      level: 3,
      moduleId: String(task.moduleId || modules[0]?.id || 'core'),
      title: String(task.title || id),
      objective: String(task.objective || ''),
      deps: (Array.isArray(task.deps) ? task.deps : []).map(String).filter((dep) => dep !== id),
      inputs: [],
      outputs,
      files: outputs,
      tests: Array.isArray(task.tests) ? task.tests.map(String) : [],
      packages: Array.isArray(task.packages) ? task.packages.map(String) : [],
      references: [],
      acceptance,
      subtasks: acceptance.map((text, subtaskIndex) => ({ id: `${id}.${subtaskIndex + 1}`, objective: text, status: 'pending' })),
      complexity: Number(task.complexity) || 2,
      agentRole: 'coding',
      status: 'PLANNED',
      attempts: 0,
      history: [],
      evidence: null,
      branch: null,
      workspace: null,
      note: '',
      lease: null,
      generator: 'provider',
    };
  });

  return {
    title: String(result.title || headline(prompt)),
    blueprint: { id: 'provider-plan', name: String(result.title || 'Mission'), summary: 'Architecture created by the planning agent.', reuse: [] },
    modules: modules.length ? modules : [{ id: 'core', name: 'Core', objective: 'Mission deliverables' }],
    tasks,
    variables: {},
  };
}

/** Generate the files of one blueprint capability, with variables applied. */export function generateCapabilityFiles(blueprint, capability) {
  return renderFiles(blueprint, capability.files, { APP_NAME: blueprint.appName, APP_SLUG: blueprint.slug });
}

export function rankTasksByLevel(tasks) {
  return Object.values(tasks).sort((a, b) => (a.complexity || 1) - (b.complexity || 1) || a.id.localeCompare(b.id));
}
