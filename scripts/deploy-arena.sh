#!/usr/bin/env bash
# Deploy the arena to the Linux server: the adapter first, then the built app.
#
#   bash scripts/deploy-arena.sh <commit-sha> [adapter-port]
#
# The adapter is the one place the API's own records are turned into the arena's
# contract, so the arena never draws a fixture: it is installed from this
# repository at the commit given, started by systemd and put in front of the
# domain's `/api/v1/competitions`. The arena itself is then built with the API
# base URL of the domain and its `dist` is served at `/arena/`.
set -euo pipefail

SHA="${1:?the commit to deploy}"
PORT="${2:-8092}"
REPO="https://raw.githubusercontent.com/pedrammokarrami/code-studio/${SHA}"
SITE=/var/www/aigameria-hub
STAMP=$(date +%Y%m%d-%H%M%S)

say() { printf '%s\n' "$*"; }

say "== adapter =="
mkdir -p /opt/aigameria/arena-adapter
curl -fsSL -o /opt/aigameria/arena-adapter/arena-adapter.js "$REPO/server/arena-adapter.js"
node --check /opt/aigameria/arena-adapter/arena-adapter.js

cat > /etc/systemd/system/aigameria-arena-adapter.service <<UNIT
[Unit]
Description=AIGAMERIA Arena adapter (real API to the arena contract)
After=network.target

[Service]
Environment=PORT=${PORT}
Environment=AIGAMERIA_API=http://127.0.0.1:8090
ExecStart=/usr/bin/node /opt/aigameria/arena-adapter/arena-adapter.js
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
UNIT

systemctl daemon-reload
systemctl enable --now aigameria-arena-adapter
systemctl restart aigameria-arena-adapter
sleep 2
systemctl is-active aigameria-arena-adapter
curl -fsS "http://127.0.0.1:${PORT}/health" | head -c 300
say ""

say "== arena build =="
cd /opt/aigameria/arena-repo
# The arena's only dependency that is not already installed on the server is the
# browser vision model package; its install scripts are skipped because the model
# itself is fetched in the browser at runtime.
if [ ! -f node_modules/@huggingface/transformers/package.json ]; then
  npm install --no-audit --no-fund --ignore-scripts "@huggingface/transformers@^4.3.2" >/tmp/arena-install.log 2>&1 || {
    tail -20 /tmp/arena-install.log
    exit 1
  }
fi
VITE_API_BASE_URL=https://aigameria.com npx vite build --base=/arena/ >/tmp/arena-build.log 2>&1 || {
  tail -25 /tmp/arena-build.log
  exit 1
}
grep -o 'assets/index-[^"]*' dist/index.html

say "== arena publish =="
cp -a "$SITE/arena" "/root/code-studio-backups/arena.$STAMP"
rm -rf "$SITE/arena.new"
cp -a dist "$SITE/arena.new"
test -s "$SITE/arena.new/index.html"
rm -rf "$SITE/arena"
mv "$SITE/arena.new" "$SITE/arena"

say "== nginx =="
cp -a /etc/nginx/sites-enabled/aigameria "/root/code-studio-backups/aigameria.nginx.$STAMP"
PORT="$PORT" python3 - <<'PY'
import os
port = os.environ['PORT']
path = '/etc/nginx/sites-enabled/aigameria'
text = open(path).read()
out = []
inserted = False
for line in text.split('\n'):
    head = line.strip()
    if head.startswith('location = /api/v1/competitions') or head.startswith('location /api/v1/competitions'):
        continue
    if not inserted and head.startswith('location /api/v1/ {'):
        out.append('    location /api/v1/competitions { proxy_pass http://127.0.0.1:%s; }' % port)
        inserted = True
    out.append(line)
if not inserted:
    raise SystemExit('no /api/v1/ insertion point')
open(path, 'w').write('\n'.join(out))
print('nginx patched to', port)
PY

if nginx -t; then
  systemctl reload nginx
  cp -a /etc/nginx/sites-enabled/aigameria /etc/nginx/sites-available/aigameria
else
  cp -a "/root/code-studio-backups/aigameria.nginx.$STAMP" /etc/nginx/sites-enabled/aigameria
  echo 'nginx rejected the change: restored'
  exit 1
fi

say "== live =="
for path in '/arena/' '/api/v1/competitions' '/api/v1/competitions/majors'; do
  printf '%s ' "$path"
  curl -sk -o /dev/null -w '%{http_code}\n' --resolve aigameria.com:443:127.0.0.1 "https://aigameria.com$path"
done
