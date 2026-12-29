#!/usr/bin/env bash
# Independent Petros Call (Relay SMS bridge) deployment on aipetros.xyz/petros-call.
# Runs on the Linux server as root. Creates /opt/petros-call, one Docker
# container, and its own nginx snippets + include lines; touches nothing else.
# Single-button helper setup build with reliable Quick connect notification.
set -euo pipefail

APP_DIR=/opt/petros-call
CONTAINER=petros-call
IMAGE=petros-call:latest
REPO_URL=https://github.com/pedrammokarrami/Ai-petros-call.git
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
VHOST_SRC=/etc/nginx/sites-available/aipetros
NGINX_SNIPPET=/etc/nginx/snippets/aipetros-petros-call.conf
NGINX_HTTP_SNIPPET=/etc/nginx/snippets/aipetros-petros-call-http.conf
PORT_FILE="$APP_DIR/.port"

port_in_use() {
  ss -ltn "sport = :$1" | tail -n +2 | grep -q .
}

echo "=== preflight"
command -v docker >/dev/null
command -v nginx >/dev/null
test -f "$VHOST_SRC"
grep -q 'server_name aipetros.xyz' "$VHOST_SRC"
nginx -t >/tmp/petros-call-nginx-preflight.log 2>&1
if [ ! -f "$APP_DIR/.petros-call-owned" ] && [ -e "$APP_DIR" ]; then
  echo "ERROR: $APP_DIR exists without the ownership marker; refusing to touch it" >&2
  exit 2
fi
if [ -f "$PORT_FILE" ]; then
  PORT=$(cat "$PORT_FILE")
  if port_in_use "$PORT"; then
    if ! docker ps --format '{{.Names}}' | grep -qx "$CONTAINER"; then
      echo "ERROR: recorded port $PORT is in use by another service" >&2
      exit 2
    fi
  fi
  echo "preflight: reusing recorded port $PORT"
else
  PORT=""
  for candidate in 8103 8113 8123 8133 8143 8153 8163 8173; do
    if ! port_in_use "$candidate"; then
      PORT="$candidate"
      break
    fi
  done
  if [ -z "$PORT" ]; then
    echo "ERROR: no free port found in the 8103-8173 range" >&2
    exit 2
  fi
  echo "preflight: picked free port $PORT"
fi
echo "preflight PASS"

echo "=== directories, backups, env"
mkdir -p "$APP_DIR/data" "$APP_DIR/logs" "$APP_DIR/backups/$STAMP"
touch "$APP_DIR/.petros-call-owned"
echo "$PORT" > "$PORT_FILE"
cp -a "$VHOST_SRC" "$APP_DIR/backups/$STAMP/aipetros.vhost"
if [ -f "$APP_DIR/.env" ]; then
  cp -a "$APP_DIR/.env" "$APP_DIR/backups/$STAMP/.env.before"
fi
if [ ! -f "$APP_DIR/.env" ]; then
  cat > "$APP_DIR/.env" <<'ENV'
PORT=8080
BASE_PATH=/petros-call
DATA_DIR=/data
TZ_NAME=Asia/Tehran
DEMO_SEED=1
PAIR_CODE=
AUTH_FAIL_LIMIT=20
AUTH_FAIL_WINDOW_SEC=300
SMS_GATEWAY_URL=
SMS_GATEWAY_USER=
SMS_GATEWAY_PASS=
SMS_GATEWAY_TOKEN=
SMS_GATEWAY_SIM=
WEBHOOK_MAX_AGE_SEC=300
APNS_KEY_P8=
APNS_KEY_ID=
APNS_TEAM_ID=
APNS_BUNDLE_ID=app.petros.call
APNS_ENV=
ENV
  echo "wrote default $APP_DIR/.env"
else
  echo "keeping existing $APP_DIR/.env"
fi
chmod 600 "$APP_DIR/.env"

# One 6-digit pair code identifies the owner's web app and phone. It is generated
# once, kept in .env, and copied to credentials.txt for the deploy artifact.
python3 - <<'PY'
import pathlib
import secrets

env_path = pathlib.Path('/opt/petros-call/.env')
lines = env_path.read_text(encoding='utf-8').splitlines()


def read_value(key):
    for line in lines:
        if line.startswith(key + '='):
            return line.split('=', 1)[1].strip()
    return None


def write_value(key, value):
    for i, line in enumerate(lines):
        if line.startswith(key + '='):
            lines[i] = '%s=%s' % (key, value)
            return
    lines.append('%s=%s' % (key, value))


pair_code = read_value('PAIR_CODE') or ''
if len(pair_code) != 6 or not pair_code.isdigit():
    pair_code = str(100000 + secrets.randbelow(900000))
    write_value('PAIR_CODE', pair_code)
    print('generated a new 6-digit pair code')
# The pair code replaces the old separate secrets: clear them so it stays unambiguous.
for legacy in ('API_TOKEN', 'WEBHOOK_SECRET'):
    if read_value(legacy) is not None:
        write_value(legacy, '')
env_path.write_text('\n'.join(lines) + '\n', encoding='utf-8')

credentials = pathlib.Path('/opt/petros-call/credentials.txt')
credentials.write_text(
    'Petros Call\n'
    'App URL: https://aipetros.xyz/petros-call/\n'
    'Pairing: open the Android app and type the 6-digit code it shows (it changes every minute) '
    'in the web app.\n'
    'Android APK: https://aipetros.xyz/petros-call/petros-call.apk\n'
    'iPhone IPA (SideStore / iloader): https://aipetros.xyz/petros-call/petros-call.ipa\n'
    'Master code for scripts (Bearer): %s\n'
    % pair_code,
    encoding='utf-8',
)
credentials.chmod(0o600)
print('credentials file written')
PY

echo "=== source repository"
if [ -d "$APP_DIR/app/.git" ]; then
  git -C "$APP_DIR/app" fetch --depth 1 origin main
  git -C "$APP_DIR/app" reset --hard FETCH_HEAD
  git -C "$APP_DIR/app" clean -fd
else
  rm -rf "$APP_DIR/app"
  git clone --depth 1 --branch main "$REPO_URL" "$APP_DIR/app"
fi
echo "source commit: $(git -C "$APP_DIR/app" log -1 --format='%h %s')"

echo "=== docker image"
docker build -t "$IMAGE" "$APP_DIR/app"
docker image prune -f >/dev/null 2>&1 || true

echo "=== docker container"
docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
docker run -d --name "$CONTAINER" --restart unless-stopped \
  -p "127.0.0.1:$PORT:8080" \
  -v "$APP_DIR/data:/data" \
  --env-file "$APP_DIR/.env" \
  "$IMAGE"
docker ps --filter "name=$CONTAINER" --format '{{.Names}} {{.Status}} {{.Ports}}'

HEALTH=""
for i in $(seq 1 45); do
  if HEALTH=$(curl -fsS -m 3 "http://127.0.0.1:$PORT/petros-call/api/health" 2>/dev/null) && echo "$HEALTH" | grep -q 'petros-call'; then
    break
  fi
  sleep 1
done
if ! echo "${HEALTH:-}" | grep -q 'petros-call'; then
  echo "ERROR: container did not answer /api/health; last logs:" >&2
  docker logs --tail 40 "$CONTAINER" >&2 || true
  exit 1
fi
echo "origin health: $HEALTH"

echo "=== android apk"
# The latest built APK (in-app Wireless debugging pairing with the Quick connect
# notification reply and bundled Conscrypt TLS) is fetched fresh from the
# android-latest release on every deploy.
APK_FILE="$APP_DIR/data/petros-call.apk"
APK_URL=https://github.com/pedrammokarrami/Ai-petros-call/releases/download/android-latest/petros-call.apk
if curl -fsSL -m 180 -o "$APK_FILE.tmp" "$APK_URL"; then
  if [ "$(head -c 2 "$APK_FILE.tmp")" = "PK" ]; then
    mv "$APK_FILE.tmp" "$APK_FILE"
    echo "apk updated: $(wc -c < "$APK_FILE") bytes"
  else
    rm -f "$APK_FILE.tmp"
    echo "apk download was not a zip/apk; keeping the previous file"
  fi
else
  rm -f "$APK_FILE.tmp"
  echo "apk download skipped (no android-latest release yet)"
fi

echo "=== ios ipa"
IPA_FILE="$APP_DIR/data/petros-call.ipa"
IPA_URL=https://github.com/pedrammokarrami/Ai-petros-call/releases/download/ios-latest/petros-call.ipa
if curl -fsSL -m 180 -o "$IPA_FILE.tmp" "$IPA_URL"; then
  if [ "$(head -c 2 "$IPA_FILE.tmp")" = "PK" ]; then
    mv "$IPA_FILE.tmp" "$IPA_FILE"
    echo "ipa updated: $(wc -c < "$IPA_FILE") bytes"
  else
    rm -f "$IPA_FILE.tmp"
    echo "ipa download was not a zip/ipa; keeping the previous file"
  fi
else
  rm -f "$IPA_FILE.tmp"
  echo "ipa download skipped (no ios-latest release yet)"
fi

echo "=== nginx snippets"
mkdir -p /etc/nginx/snippets
cat > "$NGINX_SNIPPET" <<'NGINX'
# Petros Call (Relay SMS bridge) on aipetros.xyz/petros-call.
location = /petros-call { return 301 /petros-call/; }
location = /petros-call/petros-call.apk {
    proxy_pass http://127.0.0.1:__PORT__/petros-call/api/apk;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    access_log /var/log/nginx/aipetros-petros-call.access.log;
}
location = /petros-call/petros-call.ipa {
    proxy_pass http://127.0.0.1:__PORT__/petros-call/api/ipa;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    access_log /var/log/nginx/aipetros-petros-call.access.log;
}
location = /petros-call/api/audio {
    proxy_pass http://127.0.0.1:__PORT__;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_buffering off;
    proxy_read_timeout 1h;
    proxy_send_timeout 1h;
    access_log /var/log/nginx/aipetros-petros-call.access.log;
}
location ^~ /petros-call/ {
    proxy_pass http://127.0.0.1:__PORT__;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header Connection "";
    proxy_buffering off;
    proxy_cache off;
    gzip off;
    proxy_connect_timeout 5s;
    proxy_send_timeout 1h;
    proxy_read_timeout 1h;
    client_max_body_size 2m;
    access_log /var/log/nginx/aipetros-petros-call.access.log;
}
NGINX
sed -i "s/__PORT__/$PORT/" "$NGINX_SNIPPET"
grep -q "proxy_pass http://127.0.0.1:$PORT;" "$NGINX_SNIPPET"

cat > "$NGINX_HTTP_SNIPPET" <<'NGINXHTTP'
location = /petros-call { return 301 https://$host$request_uri; }
location ^~ /petros-call/ { return 301 https://$host$request_uri; }
NGINXHTTP

python3 - <<'PY'
import pathlib
import re

path = pathlib.Path('/etc/nginx/sites-available/aipetros')
lines = path.read_text(encoding='utf-8').splitlines()
if 'aipetros-petros-call.conf' in '\n'.join(lines):
    print('petros-call includes already present')
else:
    out = []
    in_server = False
    depth = 0
    block = []
    for line in lines:
        if not in_server and re.match(r'^\s*server\s*\{', line):
            in_server = True
            depth = line.count('{') - line.count('}')
            block = [line]
            continue
        if in_server:
            block.append(line)
            depth += line.count('{') - line.count('}')
            if depth <= 0:
                is_https = any('443' in l or 'ssl' in l for l in block if l.strip().startswith('listen'))
                snippet = 'aipetros-petros-call.conf' if is_https else 'aipetros-petros-call-http.conf'
                closing = block.pop()
                insert_at = len(block)
                for idx, l in enumerate(block):
                    if l.strip() == 'client_max_body_size 200m;':
                        insert_at = idx + 1
                        break
                block.insert(insert_at, '    include /etc/nginx/snippets/%s;' % snippet)
                block.append(closing)
                out.extend(block)
                in_server = False
                block = []
                depth = 0
            continue
        out.append(line)
    if in_server:
        raise SystemExit('unbalanced server block in the aipetros vhost')
    path.write_text('\n'.join(out) + '\n', encoding='utf-8')
    print('inserted petros-call include lines into the aipetros vhost')
PY

if ! nginx -t; then
  echo "ERROR: nginx rejected the change; restoring the previous aipetros vhost" >&2
  cp -a "$APP_DIR/backups/$STAMP/aipetros.vhost" "$VHOST_SRC"
  nginx -t && systemctl reload nginx
  exit 1
fi
systemctl reload nginx
sleep 1

echo "=== origin checks through nginx"
ORIGIN_HEALTH=""
for i in $(seq 1 10); do
  if ORIGIN_HEALTH=$(curl -fsS -m 5 --resolve aipetros.xyz:443:127.0.0.1 https://aipetros.xyz/petros-call/api/health 2>/dev/null) && echo "$ORIGIN_HEALTH" | grep -q 'petros-call'; then
    break
  fi
  sleep 1
done
test -n "${ORIGIN_HEALTH:-}"
echo "$ORIGIN_HEALTH" | grep -q '"service":"petros-call"'
curl -fsS -m 10 --resolve aipetros.xyz:443:127.0.0.1 https://aipetros.xyz/petros-call/ | grep -q '<div id="root">'
echo "origin page PASS"
curl -fsS -I -m 10 --resolve aipetros.xyz:443:127.0.0.1 https://aipetros.xyz/petros-call/petros-call.apk \
  | grep -qi 'content-type: application/vnd.android.package-archive'
echo "origin apk route PASS"
if echo "${ORIGIN_HEALTH:-}" | grep -q '"ipa":{"available":true'; then
  curl -fsS -I -m 10 --resolve aipetros.xyz:443:127.0.0.1 https://aipetros.xyz/petros-call/petros-call.ipa \
    | grep -qi 'content-disposition: attachment; filename="petros-call.ipa"'
  echo "origin ipa route PASS"
else
  echo "origin ipa route skipped (ipa not published yet)"
fi
HTTP_CHECK=$(curl -sS -o /dev/null -w '%{http_code} %{redirect_url}' --resolve aipetros.xyz:80:127.0.0.1 http://aipetros.xyz/petros-call/)
echo "http->https check: $HTTP_CHECK"
echo "$HTTP_CHECK" | grep -q '^301 https://aipetros.xyz/petros-call/'
echo "petros-call deploy PASS"
