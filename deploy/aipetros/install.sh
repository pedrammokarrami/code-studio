#!/usr/bin/env bash
# Independent Petros Token Pools deployment on aipetros.xyz.
# Runs on the Linux server as root. Creates its own directory, user, Redis
# instance, systemd services and nginx snippet; never touches AIGAMERIA.
set -euo pipefail

APP_DIR=/opt/petros-aipetros
PORT=8098
REDIS_PORT=8102
SVC=petros-aipetros.service
REDIS_SVC=petros-aipetros-redis.service
REPO_URL=https://github.com/pedrammokarrami/Petros-Token-Pools-ci.git
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
VHOST_SRC=/etc/nginx/sites-available/aipetros
NGINX_SNIPPET=/etc/nginx/snippets/aipetros-petros.conf
NGINX_HTTP_SNIPPET=/etc/nginx/snippets/aipetros-petros-http.conf
FAIL_PID=""
trap 'if [ -n "${FAIL_PID:-}" ]; then kill "$FAIL_PID" 2>/dev/null || true; fi' EXIT

echo "=== preflight (read-only)"
test -f "$VHOST_SRC"
grep -q 'server_name aipetros.xyz' "$VHOST_SRC"
nginx -t >/tmp/aipetros-nginx-preflight.log 2>&1
BEFORE_AIGAMERIA_SHA=$(sha256sum /etc/nginx/sites-enabled/aigameria | awk '{print $1}')
BEFORE_PETROS_HEALTH=$(curl -fsS -m 5 http://127.0.0.1:8097/health || true)
BEFORE_DOCKER_NAMES=$(docker ps --format '{{.Names}}' | sort | tr '\n' ' ')
echo "aigameria vhost sha256=$BEFORE_AIGAMERIA_SHA"
echo "existing petros health=$BEFORE_PETROS_HEALTH"
echo "running containers: $BEFORE_DOCKER_NAMES"

if [ ! -f "$APP_DIR/.petros-aipetros-owned" ]; then
  if [ -e "$APP_DIR" ]; then
    echo "ERROR: $APP_DIR exists without the ownership marker; refusing to touch it" >&2
    exit 2
  fi
  for p in "$PORT" "$REDIS_PORT"; do
    if ss -ltn "sport = :$p" | tail -n +2 | grep -q .; then
      echo "ERROR: port $p is already in use; refusing to continue" >&2
      exit 2
    fi
  done
  echo "preflight ports free: $PORT and $REDIS_PORT"
else
  echo "preflight: existing owned installation detected at $APP_DIR"
fi
echo "preflight PASS"

echo "=== directories, dedicated user, backup"
mkdir -p "$APP_DIR" "$APP_DIR/app" "$APP_DIR/venv" "$APP_DIR/redis/data" \
  "$APP_DIR/logs" "$APP_DIR/evidence" "$APP_DIR/backups"
touch "$APP_DIR/.petros-aipetros-owned"
if ! id -u petros-aipetros >/dev/null 2>&1; then
  useradd --system --user-group --home-dir "$APP_DIR" --shell /usr/sbin/nologin petros-aipetros
fi
BACKUP_DIR="$APP_DIR/backups/$STAMP"
mkdir -p "$BACKUP_DIR"
chmod 700 "$APP_DIR/backups" "$BACKUP_DIR"
cp -a "$VHOST_SRC" "$BACKUP_DIR/aipetros.vhost"
tar -czf "$BACKUP_DIR/etc-nginx.tgz" -C / etc/nginx 2>/dev/null || true
if [ -f "$APP_DIR/.env" ]; then
  cp -a "$APP_DIR/.env" "$BACKUP_DIR/env.before"
  chmod 600 "$BACKUP_DIR/env.before"
fi
cat > "$BACKUP_DIR/rollback.sh" <<'ROLLBACK'
#!/usr/bin/env bash
set -euo pipefail
BACKUP_DIR="$(cd "$(dirname "$0")" && pwd)"
systemctl disable --now petros-aipetros.service 2>/dev/null || true
systemctl disable --now petros-aipetros-redis.service 2>/dev/null || true
if [ -f "$BACKUP_DIR/aipetros.vhost" ]; then
  cp "$BACKUP_DIR/aipetros.vhost" /etc/nginx/sites-available/aipetros
  python3 - <<'PY'
import pathlib
p = pathlib.Path('/etc/nginx/sites-available/aipetros')
lines = p.read_text(encoding='utf-8').splitlines()
kept = [line for line in lines if 'aipetros-petros' not in line]
p.write_text('\n'.join(kept) + '\n', encoding='utf-8')
PY
fi
rm -f /etc/nginx/snippets/aipetros-petros.conf /etc/nginx/snippets/aipetros-petros-http.conf
rm -f /etc/systemd/system/petros-aipetros.service /etc/systemd/system/petros-aipetros-redis.service
systemctl daemon-reload
nginx -t && systemctl reload nginx
echo "Rolled back aipetros.xyz Petros routes and services; data remains in /opt/petros-aipetros"
ROLLBACK
chmod 700 "$BACKUP_DIR/rollback.sh"
echo "backup directory: $BACKUP_DIR"

echo "=== source repository"
if [ -d "$APP_DIR/app/.git" ]; then
  git -C "$APP_DIR/app" fetch --depth 1 origin main
  git -C "$APP_DIR/app" reset --hard FETCH_HEAD
  git -C "$APP_DIR/app" clean -fd
else
  rm -rf "$APP_DIR/app"
  git clone --depth 1 --branch main "$REPO_URL" "$APP_DIR/app"
fi
SOURCE_COMMIT=$(git -C "$APP_DIR/app" log -1 --format='%H')
SOURCE_SUBJECT=$(git -C "$APP_DIR/app" log -1 --format='%h %s')
echo "source commit: $SOURCE_SUBJECT"

echo "=== python venv and dependencies"
if [ ! -x "$APP_DIR/venv/bin/python" ]; then
  python3 -m venv "$APP_DIR/venv"
fi
"$APP_DIR/venv/bin/pip" install --quiet --upgrade pip
"$APP_DIR/venv/bin/pip" install --quiet --no-cache-dir -r "$APP_DIR/app/requirements.txt"
"$APP_DIR/venv/bin/python" -c 'import fastapi, uvicorn, httpx, pydantic_settings, redis, cryptography; print("venv deps ok")'

echo "=== independent configuration"
if [ ! -f "$APP_DIR/.env" ]; then
  python3 - <<'PY'
import pathlib, secrets

root = pathlib.Path('/opt/petros-aipetros')
admin_token = 'aipetros-admin-' + secrets.token_hex(24)
secret_key = secrets.token_hex(32)
values = {
    'PETROS_HOST': '127.0.0.1',
    'PETROS_PORT': '8098',
    'PETROS_ENVIRONMENT': 'production',
    'PETROS_LOG_LEVEL': 'INFO',
    'PETROS_DOCS_ENABLED': 'true',
    'PETROS_REDIS_URL': 'redis://127.0.0.1:8102/0',
    'PETROS_REDIS_PREFIX': 'aipetros_pools:',
    # The public /v1 API works without any key; a key is optional (only the
    # browser local server on /get-ai generates one for itself).
    'PETROS_API_KEYS': '',
    'PETROS_ALLOW_ANONYMOUS': 'true',
    'PETROS_ADMIN_TOKEN': admin_token,
    'PETROS_SECRET_KEY': secret_key,
    'PETROS_CORS_ORIGINS': '*',
    'PETROS_DEFAULT_MODEL': 'petros-auto',
    'PETROS_GUARD_ENABLED': 'true',
    'PETROS_HIDE_INTERNAL_DETAILS': 'true',
    'PETROS_PROVIDER_ORDER': 'kilo,pollinations,aihorde,freecode',
    'PETROS_DEFAULT_MAX_TOKENS': '1024',
    'PETROS_MAX_TOKENS_CAP': '8192',
    'PETROS_MAX_MESSAGES': '100',
    'PETROS_MAX_INPUT_CHARS': '200000',
    'PETROS_MAX_REQUEST_BYTES': '12582912',
    'PETROS_REQUEST_TIMEOUT': '90',
    'PETROS_MAX_ATTEMPTS': '3',
    'PETROS_FAILURE_THRESHOLD': '2',
    'PETROS_COOLDOWN_SECONDS': '600',
    'PETROS_UNAVAILABLE_COOLDOWN_SECONDS': '3600',
    'PETROS_RATE_LIMIT_COOLDOWN_SECONDS': '60',
    'PETROS_RATE_LIMIT_PER_MINUTE': '120',
    'PETROS_IDEMPOTENCY_TTL_S': '3600',
    'PETROS_KEY_COOLDOWN_SECONDS': '3600',
    'PETROS_PROVIDER_DAILY_REQUESTS': '',
    'PETROS_PROVIDER_DAILY_TOKENS': '',
    # Independent keyless providers: no AIGAMERIA credentials are reused.
    'PETROS_KILO_ENABLED': 'true',
    'PETROS_KILO_BASE': 'https://ai-gateway.kilo.ai/api/v1',
    'PETROS_KILO_API_KEY': '',
    'PETROS_KILO_MODELS': (
        'upstage/solar-mini-4-5-free,recursive/flint-v1.1:free,kilo-auto/free'
    ),
    'PETROS_KILO_TIMEOUT': '120',
    'PETROS_POLLINATIONS_ENABLED': 'true',
    'PETROS_POLLINATIONS_BASE': 'https://text.pollinations.ai',
    'PETROS_POLLINATIONS_MODEL': 'openai-fast',
    'PETROS_POLLINATIONS_TOKEN': '',
    'PETROS_POLLINATIONS_REFERRER': 'aipetros-xyz',
    'PETROS_POLLINATIONS_TIMEOUT': '90',
    'PETROS_POLLINATIONS_GATEWAY_BASE': 'https://gen.pollinations.ai/v1',
    'PETROS_POLLINATIONS_GATEWAY_MODEL': 'openai/gpt-6.3-astra',
    'PETROS_POLLINATIONS_GATEWAY_TIMEOUT': '90',
    'PETROS_DUCKDUCKGO_ENABLED': 'false',
    'PETROS_DUCKDUCKGO_BASE': 'https://duckduckgo.com',
    'PETROS_DUCKDUCKGO_MODEL': 'gpt-4o-mini',
    'PETROS_DUCKDUCKGO_TIMEOUT': '60',
    'PETROS_AIHORDE_ENABLED': 'true',
    'PETROS_AIHORDE_BASE': 'https://aihorde.net/api/v2',
    'PETROS_AIHORDE_API_KEY': '0000000000',
    'PETROS_AIHORDE_MODEL': 'aihorde-auto',
    'PETROS_AIHORDE_TIMEOUT': '120',
    'PETROS_AIHORDE_POLL_INTERVAL': '2',
    'PETROS_AIHORDE_MAX_CONTEXT': '4096',
    'PETROS_AIFREE_ENABLED': 'false',
    'PETROS_AIFREE_BASE': 'https://aifreeforever.com',
    'PETROS_AIFREE_MODEL': 'gpt-6-3-astra',
    'PETROS_AIFREE_TIMEOUT': '90',
    'PETROS_FREE_GATEWAY_BASE': '',
    'PETROS_FREE_GATEWAY_API_KEY': '',
    'PETROS_FREE_GATEWAY_TIMEOUT': '90',
    # freecode.sh (free AI coding agent): enabled once an API key is set;
    # coding tasks prefer it as router model and route target.
    'PETROS_FREECODE_ENABLED': 'true',
    'PETROS_FREECODE_BASE': 'https://freecode.sh/api/v1',
    'PETROS_FREECODE_API_KEY': '',
    'PETROS_FREECODE_MODELS': 'free,muse-ember,gpt-astra,ergo,gemini-neon',
    'PETROS_FREECODE_TIMEOUT': '90',
    'PETROS_NVIDIA_API_KEY': '',
    'PETROS_NVIDIA_BASE': 'https://integrate.api.nvidia.com',
    'PETROS_NVIDIA_TIMEOUT': '60',
    'PETROS_DEEPSEEK_API_KEY': '',
    'PETROS_DEEPSEEK_BASE': 'https://api.deepseek.com',
    'PETROS_DEEPSEEK_MODEL': 'deepseek-flash',
    'PETROS_DEEPSEEK_TIMEOUT': '120',
    'PETROS_GEMINI_API_KEY': '',
    'PETROS_GEMINI_BASE': 'https://generativelanguage.googleapis.com/v1beta/openai',
    'PETROS_GEMINI_MODELS': 'gemini-3.5-flash-lite',
    'PETROS_GEMINI_TIMEOUT': '90',
    'PETROS_OPENROUTER_API_KEY': '',
    'PETROS_OPENROUTER_BASE': 'https://openrouter.ai/api/v1',
    'PETROS_OPENROUTER_MODEL': 'openrouter/free',
    'PETROS_OPENROUTER_TIMEOUT': '90',
    # Keep provider env fallbacks empty so this instance never picks up
    # credentials from the host environment or AIGAMERIA.
    'DEEPSEEK_API_KEY': '',
    'NVIDIA_API_KEY': '',
    'GEMINI_API_KEY': '',
    'OPENROUTER_API_KEY': '',
    'POLLINATIONS_TOKEN': '',
    'AIGAMERIA_POLLINATIONS_TOKEN': '',
    'FREE_LLM_BASE_URL': '',
    'FREE_LLM_API_KEY': '',
    'FREECODE_API_KEY': '',
    'FREECODE_TOKEN': '',
    'KILO_API_KEY': '',
}
env_path = root / '.env'
env_path.write_text('\n'.join(f'{k}={v}' for k, v in values.items()) + '\n', encoding='utf-8')
env_path.chmod(0o600)
creds = root / 'credentials.txt'
creds.write_text(
    'base_url=https://aipetros.xyz/v1\n'
    'api_key=(none required; the gateway is open)\n'
    f'admin_token={admin_token}\n',
    encoding='utf-8',
)
creds.chmod(0o600)
print('created .env and credentials.txt (open gateway: no API key required)')
PY
else
  echo "existing .env kept unchanged"
fi

python3 - <<'PY'
import pathlib
path = pathlib.Path('/opt/petros-aipetros/.env')
updates = {
    # Live probe from this server returned HTTP 418 from DuckDuckGo; keep the
    # adapter implemented but do not advertise an unverified provider.
    'PETROS_DUCKDUCKGO_ENABLED': 'false',
    # The gateway works without any key; the only key generated is the browser
    # local server key on /get-ai (pk_local_…).
    'PETROS_ALLOW_ANONYMOUS': 'true',
    'PETROS_API_KEYS': '',
    # Only unauthenticated routes are allowed in auto-routing on this service.
    # Kilo Gateway free models come first: no key, tools and large context, so
    # tasks do not have to be squeezed under Pollinations' 16k/45s limits.
    'PETROS_PROVIDER_ORDER': 'kilo,pollinations,aihorde,freecode',
    'PETROS_MAX_ATTEMPTS': '3',
    # A tool request may wait out Pollinations' 45s anonymous window.
    'PETROS_REQUEST_TIMEOUT': '90',
    'PETROS_POLLINATIONS_TIMEOUT': '90',
    'PETROS_KILO_ENABLED': 'true',
    'PETROS_KILO_BASE': 'https://ai-gateway.kilo.ai/api/v1',
    'PETROS_KILO_API_KEY': '',
    'PETROS_KILO_MODELS': (
        'upstage/solar-mini-4-5-free,recursive/flint-v1.1:free,kilo-auto/free'
    ),
    'PETROS_KILO_TIMEOUT': '120',
    'KILO_API_KEY': '',
    'PETROS_FREECODE_ENABLED': 'true',
    'PETROS_FREECODE_BASE': 'https://freecode.sh/api/v1',
    'PETROS_FREECODE_API_KEY': '',
    'PETROS_FREECODE_MODELS': 'free,muse-ember,gpt-astra,ergo,gemini-neon',
    'PETROS_FREECODE_TIMEOUT': '90',
    'FREECODE_API_KEY': '',
    'FREECODE_TOKEN': '',
    'PETROS_POLLINATIONS_ENABLED': 'true',
    'PETROS_POLLINATIONS_TOKEN': '',
    'POLLINATIONS_TOKEN': '',
    'AIGAMERIA_POLLINATIONS_TOKEN': '',
    'PETROS_AIHORDE_ENABLED': 'true',
    'PETROS_AIFREE_ENABLED': 'false',
    'PETROS_FREE_GATEWAY_BASE': '',
    'PETROS_FREE_GATEWAY_API_KEY': '',
    'FREE_LLM_BASE_URL': '',
    'FREE_LLM_API_KEY': '',
    # No provider keys on this no-account deployment (keyed providers are not
    # in PETROS_PROVIDER_ORDER; clear old keys so nothing can leak in later).
    'PETROS_NVIDIA_API_KEY': '',
    'PETROS_DEEPSEEK_API_KEY': '',
    'PETROS_GEMINI_API_KEY': '',
    'PETROS_OPENROUTER_API_KEY': '',
    'NVIDIA_API_KEY': '',
    'DEEPSEEK_API_KEY': '',
    'GEMINI_API_KEY': '',
    'OPENROUTER_API_KEY': '',
    # Keep router requests on the public free route; do not inherit custom
    # tokened routers or a previous router chain from an older .env. The
    # router is off on aipetros because it has a single tool-capable provider
    # and its fallback calls would spend the same Pollinations 45s window.
    'PETROS_ROUTER_ENABLED': 'false',
    'PETROS_ROUTER_BASE': 'https://www.grexlabs.in/api/v1',
    'PETROS_ROUTER_MODEL': 'deepseek/deepseek-v4:free',
    'PETROS_ROUTER_API_KEY': '',
    'PETROS_ROUTER_FALLBACK_MODELS': '',
    'PETROS_ROUTER_CHAIN': '',
    # AI security guard: fixed aipetros identity, prompt-injection refusal and
    # hidden provider/model/routing internals on the public API.
    'PETROS_GUARD_ENABLED': 'true',
    'PETROS_HIDE_INTERNAL_DETAILS': 'true',
    # Claude Code (Anthropic Messages API) keeps long conversations with many
    # tool round-trips: allow enough messages and input context for coding.
    'PETROS_MAX_MESSAGES': '400',
    'PETROS_MAX_INPUT_CHARS': '2000000',
}
lines = path.read_text(encoding='utf-8').splitlines()
seen = set()
out = []
for line in lines:
    name, sep, _value = line.partition('=')
    if sep and name in updates and not line.lstrip().startswith('#'):
        out.append(f'{name}={updates[name]}')
        seen.add(name)
    else:
        out.append(line)
for key, value in updates.items():
    if key not in seen:
        out.append(f'{key}={value}')
path.write_text('\n'.join(out) + '\n', encoding='utf-8')
path.chmod(0o600)
print('config checked: only live-verified keyless providers remain advertised')
PY

echo "=== dedicated redis"
cat > "$APP_DIR/redis/redis.conf" <<'REDISCONF'
bind 127.0.0.1
port 8102
protected-mode yes
daemonize no
dir /opt/petros-aipetros/redis/data
appendonly yes
appendfilename "appendonly.aof"
appendfsync everysec
save 60 1
maxmemory 128mb
maxmemory-policy volatile-lru
logfile ""
REDISCONF
chmod 644 "$APP_DIR/redis/redis.conf"
chown -R petros-aipetros:petros-aipetros "$APP_DIR/redis/data"

cat > /etc/systemd/system/petros-aipetros-redis.service <<'UNIT'
[Unit]
Description=Petros AIPetros Redis (independent instance)
After=network.target

[Service]
Type=simple
User=petros-aipetros
Group=petros-aipetros
WorkingDirectory=/opt/petros-aipetros/redis/data
ExecStart=/usr/bin/redis-server /opt/petros-aipetros/redis/redis.conf
Restart=always
RestartSec=2
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full
ProtectHome=true
ReadWritePaths=/opt/petros-aipetros/redis/data
LimitNOFILE=4096

[Install]
WantedBy=multi-user.target
UNIT

cat > /etc/systemd/system/petros-aipetros.service <<'UNIT'
[Unit]
Description=Petros Token Pools API on aipetros.xyz (independent)
After=network-online.target petros-aipetros-redis.service
Wants=network-online.target petros-aipetros-redis.service

[Service]
Type=simple
User=petros-aipetros
Group=petros-aipetros
WorkingDirectory=/opt/petros-aipetros/app
Environment=PYTHONUNBUFFERED=1
Environment=PYTHONDONTWRITEBYTECODE=1
EnvironmentFile=/opt/petros-aipetros/.env
ExecStart=/opt/petros-aipetros/venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8098 --workers 1 --proxy-headers --forwarded-allow-ips=127.0.0.1 --log-level info
Restart=always
RestartSec=3
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full
ProtectHome=true
LimitNOFILE=4096

[Install]
WantedBy=multi-user.target
UNIT

chown -R root:root "$APP_DIR/app" "$APP_DIR/venv"
chmod 755 "$APP_DIR" "$APP_DIR/app" "$APP_DIR/redis"
chmod 600 "$APP_DIR/.env" "$APP_DIR/credentials.txt"

systemctl daemon-reload
systemctl enable petros-aipetros-redis.service petros-aipetros.service >/dev/null
systemctl restart petros-aipetros-redis.service
ok=0
for i in $(seq 1 20); do
  if [ "$(redis-cli -h 127.0.0.1 -p "$REDIS_PORT" ping 2>/dev/null)" = "PONG" ]; then ok=1; break; fi
  sleep 0.5
done
test "$ok" = "1"
echo "dedicated redis PONG on 127.0.0.1:$REDIS_PORT"

# The auto-routing chain on this deployment must use no provider credentials.
# Clearing the managed key ring removes keys added by an older panel install,
# which would otherwise take precedence over the empty environment tokens
# (Pollinations classic and FreeCode both use them before the env fallback).
REDIS_PREFIX=$(grep -E '^PETROS_REDIS_PREFIX=' "$APP_DIR/.env" | head -1 | cut -d= -f2- || true)
# Fall back to the app's own default when an older .env has no prefix line.
REDIS_PREFIX=${REDIS_PREFIX:-petros_pools:}
KEYRING_KEY="${REDIS_PREFIX}provider_keys"
redis-cli -h 127.0.0.1 -p "$REDIS_PORT" DEL "$KEYRING_KEY" >/dev/null
test "$(redis-cli -h 127.0.0.1 -p "$REDIS_PORT" EXISTS "$KEYRING_KEY")" = "0"
echo "managed provider key ring cleared (${KEYRING_KEY})"

systemctl restart petros-aipetros.service
ok=0
for i in $(seq 1 45); do
  if curl -fsS -m 3 "http://127.0.0.1:$PORT/health" > /tmp/aipetros-health.json 2>/dev/null; then ok=1; break; fi
  sleep 1
done
if [ "$ok" != "1" ]; then
  echo "ERROR: app did not become healthy" >&2
  journalctl -u "$SVC" -n 60 --no-pager >&2 || true
  exit 1
fi
echo "local health: $(cat /tmp/aipetros-health.json)"
python3 - <<'PY'
import json
h = json.load(open('/tmp/aipetros-health.json'))
assert h.get('status') == 'ok'
assert h.get('service') == 'aipetros'
assert 'redis' not in h and 'providers' not in h and 'models' not in h
print('health identity PASS:', h)
PY

echo "=== nginx snippets (existing vhost locations preserved)"
mkdir -p /etc/nginx/snippets
cat > "$NGINX_SNIPPET" <<'NGINX'
# Independent Petros Token Pools API on aipetros.xyz.
location = /v1 {
    proxy_pass http://127.0.0.1:8098;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_connect_timeout 5s;
    proxy_read_timeout 30s;
    access_log /var/log/nginx/aipetros-petros.access.log;
}
location ^~ /v1/ {
    proxy_pass http://127.0.0.1:8098;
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
    proxy_send_timeout 300s;
    proxy_read_timeout 300s;
    client_max_body_size 12m;
    access_log /var/log/nginx/aipetros-petros.access.log;
}
location = /get-ai {
    proxy_pass http://127.0.0.1:8098;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_connect_timeout 5s;
    proxy_read_timeout 30s;
    access_log /var/log/nginx/aipetros-petros.access.log;
}
location ^~ /get-ai/ {
    proxy_pass http://127.0.0.1:8098;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_connect_timeout 5s;
    proxy_read_timeout 30s;
    access_log /var/log/nginx/aipetros-petros.access.log;
}
location = /connect {
    proxy_pass http://127.0.0.1:8098;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_connect_timeout 5s;
    proxy_read_timeout 30s;
    access_log /var/log/nginx/aipetros-petros.access.log;
}
location ^~ /connect/ {
    proxy_pass http://127.0.0.1:8098;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_connect_timeout 5s;
    proxy_read_timeout 30s;
    access_log /var/log/nginx/aipetros-petros.access.log;
}
location = /health {
    proxy_pass http://127.0.0.1:8098;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_connect_timeout 5s;
    proxy_read_timeout 30s;
    access_log /var/log/nginx/aipetros-petros.access.log;
}
location = /admin {
    proxy_pass http://127.0.0.1:8098;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_connect_timeout 5s;
    proxy_read_timeout 30s;
    access_log /var/log/nginx/aipetros-petros.access.log;
}
location ^~ /admin/ {
    proxy_pass http://127.0.0.1:8098;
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
    proxy_send_timeout 300s;
    proxy_read_timeout 300s;
    client_max_body_size 12m;
    access_log /var/log/nginx/aipetros-petros.access.log;
}
location = /ai-admin {
    proxy_pass http://127.0.0.1:8098;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_connect_timeout 5s;
    proxy_read_timeout 30s;
    access_log /var/log/nginx/aipetros-petros.access.log;
}
location ^~ /ai-admin/ {
    proxy_pass http://127.0.0.1:8098;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_connect_timeout 5s;
    proxy_read_timeout 120s;
    client_max_body_size 1m;
    access_log /var/log/nginx/aipetros-petros.access.log;
}
NGINX

cat > "$NGINX_HTTP_SNIPPET" <<'NGINXHTTP'
# HTTP -> HTTPS for the Petros API and admin routes; existing hub locations stay.
location = / { return 301 https://$host$request_uri; }
location = /v1 { return 301 https://$host$request_uri; }
location ^~ /v1/ { return 301 https://$host$request_uri; }
location = /health { return 301 https://$host$request_uri; }
location = /admin { return 301 https://$host$request_uri; }
location ^~ /admin/ { return 301 https://$host$request_uri; }
location = /ai-admin { return 301 https://$host$request_uri; }
location ^~ /ai-admin/ { return 301 https://$host$request_uri; }
location = /get-ai { return 301 https://$host$request_uri; }
location ^~ /get-ai/ { return 301 https://$host$request_uri; }
location = /connect { return 301 https://$host$request_uri; }
location ^~ /connect/ { return 301 https://$host$request_uri; }
NGINXHTTP

grep -q 'proxy_buffering off;' "$NGINX_SNIPPET"
grep -q 'gzip off;' "$NGINX_SNIPPET"
grep -q 'proxy_read_timeout 300s;' "$NGINX_SNIPPET"
grep -q 'client_max_body_size 12m;' "$NGINX_SNIPPET"
echo "nginx streaming config PASS: proxy_buffering off, gzip off, 300s streaming timeout, 12m body limit"

python3 - <<'PY'
import pathlib
path = pathlib.Path('/etc/nginx/sites-available/aipetros')
text = path.read_text(encoding='utf-8')
if 'aipetros-petros-http.conf' in text or 'aipetros-petros.conf' in text:
    print('vhost includes already present')
else:
    lines = text.splitlines()
    out = []
    block = 0
    for line in lines:
        if line.strip().startswith('server {'):
            block += 1
        out.append(line)
        if line.strip() == 'client_max_body_size 200m;':
            if block == 1:
                out.append('    include /etc/nginx/snippets/aipetros-petros-http.conf;')
            elif block == 2:
                out.append('    include /etc/nginx/snippets/aipetros-petros.conf;')
    path.write_text('\n'.join(out) + '\n', encoding='utf-8')
    print('inserted Petros include lines into the existing aipetros vhost')
PY

if ! nginx -t; then
  echo "ERROR: nginx rejected the change; restoring the previous aipetros vhost" >&2
  cp -a "$BACKUP_DIR/aipetros.vhost" "$VHOST_SRC"
  nginx -t && systemctl reload nginx
  exit 1
fi
systemctl reload nginx
sleep 1
echo "nginx reloaded; origin TLS check:"
for i in $(seq 1 8); do
  if ORIGIN_HEALTH=$(curl -fsS -m 5 --resolve aipetros.xyz:443:127.0.0.1 https://aipetros.xyz/health 2>/dev/null) && echo "$ORIGIN_HEALTH" | grep -q '"service":"aipetros"'; then
    echo "$ORIGIN_HEALTH"
    break
  fi
  sleep 1
done
test -n "${ORIGIN_HEALTH:-}"
echo "$ORIGIN_HEALTH" | grep -q '"service":"aipetros"'
echo "origin HTTP->HTTPS check:"
HTTP_CHECK=$(curl -sS -o /dev/null -w '%{http_code} %{redirect_url}' --resolve aipetros.xyz:80:127.0.0.1 http://aipetros.xyz/health)
echo "$HTTP_CHECK"
echo "$HTTP_CHECK" | grep -q '^301 https://aipetros.xyz/health'

echo "=== public /get-ai local server page through nginx"
GET_AI_OK=0
for i in $(seq 1 10); do
  curl -fsS -m 10 "https://aipetros.xyz/get-ai?deploy=$STAMP" -H 'Cache-Control: no-cache' -o /tmp/aipetros-public-get-ai.html || true
  if grep -q 'id="local-url"' /tmp/aipetros-public-get-ai.html && grep -q 'id="local-key"' /tmp/aipetros-public-get-ai.html; then
    GET_AI_OK=1
    break
  fi
  sleep 3
done
test "$GET_AI_OK" = "1"
SW_OK=0
for i in $(seq 1 10); do
  curl -fsS -m 10 "https://aipetros.xyz/get-ai/sw.js?deploy=$STAMP" -H 'Cache-Control: no-cache' -D /tmp/aipetros-public-sw-headers.txt -o /tmp/aipetros-public-sw.js || true
  if grep -qi '^service-worker-allowed: /get-ai' /tmp/aipetros-public-sw-headers.txt && grep -q 'petros-local-config' /tmp/aipetros-public-sw.js; then
    SW_OK=1
    break
  fi
  sleep 3
done
test "$SW_OK" = "1"
echo "public /get-ai and /get-ai/sw.js served by petros-token-pools PASS"

echo "=== local real conversation through the deployed service (no API key)"
ADMIN_TOKEN=$(grep -E '^PETROS_ADMIN_TOKEN=' "$APP_DIR/.env" | head -1 | cut -d= -f2-)

echo "=== reset circuits left open by older releases"
curl -fsS -m 10 -X POST "http://127.0.0.1:$PORT/admin/circuits/reset" \
  -H "X-Admin-Token: $ADMIN_TOKEN" -H 'Content-Type: application/json' -d '{}' \
  -o /tmp/aipetros-circuits-reset.json
python3 - <<'PY'
import json
data = json.load(open('/tmp/aipetros-circuits-reset.json'))
assert data.get('ok') is True and data.get('reset'), data
print('circuits reset PASS: ' + ','.join(str(name) for name in data['reset']))
PY

echo "=== provider credential check (default chain must be keyless)"
curl -fsS -m 10 "http://127.0.0.1:$PORT/admin/provider-keys" \
  -H "X-Admin-Token: $ADMIN_TOKEN" -o /tmp/aipetros-provider-keys.json
python3 - <<'PY'
import json
data = json.load(open('/tmp/aipetros-provider-keys.json'))
rows = {row.get('provider'): row for row in (data.get('providers') or []) if isinstance(row, dict)}
assert rows, 'empty provider key list'
for name, row in rows.items():
    assert row.get('env_key_set') is False, f'{name} still has an environment key'
    assert row.get('keys') == [], f'{name} still has managed keys: {row.get("keys")}'
print('no-credential provider check PASS: no env or key ring key for ' + ', '.join(sorted(rows)))
PY

CHAT_CODE=000
for i in 1 2 3; do
  CHAT_CODE=$(curl -sS -m 90 -o /tmp/aipetros-local-chat.json -w '%{http_code}' \
    "http://127.0.0.1:$PORT/v1/chat/completions" \
    -H 'Content-Type: application/json' \
    -d '{"model":"petros-auto","messages":[{"role":"system","content":"You are Petros AI."},{"role":"user","content":"Hello. Introduce yourself."}],"max_tokens":64}' || true)
  echo "local chat attempt $i http=$CHAT_CODE"
  if [ "$CHAT_CODE" = "200" ]; then break; fi
  sleep 5
done
test "$CHAT_CODE" = "200"
python3 - <<'PY'
import json
data = json.load(open('/tmp/aipetros-local-chat.json'))
content = ((data.get('choices') or [{}])[0].get('message') or {}).get('content') or ''
petros = data.get('petros') or {}
assert content.strip(), 'empty assistant content'
assert 'aipetros' in content.lower(), 'assistant must identify itself as aipetros'
assert petros.get('provider') == 'aipetros', 'missing public assistant metadata'
assert data.get('model') == 'petros-auto', data.get('model')
print('local chat PASS: provider=' + str(petros.get('provider')) +
      ' model=' + str(data.get('model')) + ' content=' + repr(content[:80]))
PY

echo "=== local Anthropic Messages API (Claude Code) through the deployed service"
MESSAGES_CODE=000
for i in 1 2 3; do
  MESSAGES_CODE=$(curl -sS -m 120 -o /tmp/aipetros-local-messages.json -w '%{http_code}' \
    "http://127.0.0.1:$PORT/v1/messages" \
    -H 'Content-Type: application/json' \
    -H 'anthropic-version: 2023-06-01' \
    -H 'x-api-key: petros-open' \
    -d '{"model":"claude-sonnet-5-6","max_tokens":64,"messages":[{"role":"user","content":"Reply with the single word: ok"}]}' || true)
  echo "local /v1/messages attempt $i http=$MESSAGES_CODE"
  if [ "$MESSAGES_CODE" = "200" ]; then break; fi
  sleep 5
done
test "$MESSAGES_CODE" = "200"
python3 - <<'PY'
import json
data = json.load(open('/tmp/aipetros-local-messages.json'))
assert data.get('type') == 'message', data
assert data.get('role') == 'assistant', data
assert data.get('model') == 'claude-sonnet-5-6', data.get('model')
text = ''.join(block.get('text', '') for block in data.get('content') or [] if block.get('type') == 'text')
assert text.strip(), 'empty Anthropic message text'
usage = data.get('usage') or {}
assert isinstance(usage.get('input_tokens'), int) and isinstance(usage.get('output_tokens'), int), usage
provider = (data.get('petros') or {}).get('provider')
assert provider == 'aipetros', 'unsafe or missing provider: ' + str(provider)
print('local /v1/messages PASS: provider=' + str(provider) + ' stop_reason=' + str(data.get('stop_reason')) + ' content=' + repr(text[:80]))
PY

echo "=== anonymous Idempotency-Key replay through the deployed service"
IDEM_KEY="deploy-idem-$(date +%s)-$RANDOM"
IDEM_A=000
for i in 1 2 3; do
  IDEM_A=$(curl -sS -m 90 -o /tmp/aipetros-idem-a.json -w '%{http_code}' \
    "http://127.0.0.1:$PORT/v1/chat/completions" \
    -H 'Content-Type: application/json' \
    -H "Idempotency-Key: $IDEM_KEY" \
    -d '{"model":"petros-auto","messages":[{"role":"user","content":"Reply with the single word: ok"}],"max_tokens":32}' || true)
  echo "idempotency first attempt $i http=$IDEM_A"
  if [ "$IDEM_A" = "200" ]; then break; fi
  sleep 5
done
test "$IDEM_A" = "200"
IDEM_B=$(curl -sS -m 60 -D /tmp/aipetros-idem-b.headers -o /tmp/aipetros-idem-b.json -w '%{http_code}' \
  "http://127.0.0.1:$PORT/v1/chat/completions" \
  -H 'Content-Type: application/json' \
  -H "Idempotency-Key: $IDEM_KEY" \
  -d '{"model":"petros-auto","messages":[{"role":"user","content":"Reply with the single word: ok"}],"max_tokens":32}' || true)
echo "idempotency replay http=$IDEM_B"
test "$IDEM_B" = "200"
grep -qi '^idempotency-replayed: true' /tmp/aipetros-idem-b.headers
python3 - <<'PY'
import json
first = json.load(open('/tmp/aipetros-idem-a.json'))
second = json.load(open('/tmp/aipetros-idem-b.json'))
assert first.get('id') and first.get('id') == second.get('id'), (first.get('id'), second.get('id'))
print('anonymous idempotency replay PASS: id=' + str(first.get('id')))
PY

echo "=== usage persistence across a controlled app restart"
USAGE_BEFORE=$(curl -fsS -m 10 "http://127.0.0.1:$PORT/admin/usage" -H "X-Admin-Token: $ADMIN_TOKEN" | python3 -c 'import json,sys; print(json.load(sys.stdin)["totals"]["requests"])')
systemctl restart petros-aipetros.service
ok=0
for i in $(seq 1 45); do
  if curl -fsS -m 3 "http://127.0.0.1:$PORT/health" >/dev/null 2>&1; then ok=1; break; fi
  sleep 1
done
test "$ok" = "1"
USAGE_AFTER=$(curl -fsS -m 10 "http://127.0.0.1:$PORT/admin/usage" -H "X-Admin-Token: $ADMIN_TOKEN" | python3 -c 'import json,sys; print(json.load(sys.stdin)["totals"]["requests"])')
echo "restart persistence: requests before=$USAGE_BEFORE after=$USAGE_AFTER"
python3 - "$USAGE_BEFORE" "$USAGE_AFTER" <<'PY'
import sys
before, after = int(sys.argv[1]), int(sys.argv[2])
assert before >= 1 and after >= before, (before, after)
print('controlled restart PASS: service restarted and Redis usage persisted')
PY

echo "=== isolated provider failover test (temporary instance)"
FAIL_PORT=$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1]); s.close()')
FAIL_LOG="$APP_DIR/evidence/failover-uvicorn.log"
(
  cd "$APP_DIR/app"
  env \
    PETROS_ENVIRONMENT=production \
    PETROS_API_KEYS=sk-failover-test-key \
    PETROS_ADMIN_TOKEN=failover-admin-token \
    PETROS_SECRET_KEY=failover-secret-key \
    PETROS_REDIS_URL= \
    PETROS_REDIS_PREFIX= \
    PETROS_PROVIDER_ORDER=deepseek,pollinations,aihorde \
    PETROS_DEEPSEEK_API_KEY=sk-test-failover-not-real \
    PETROS_DEEPSEEK_BASE=http://127.0.0.1:9 \
    PETROS_DEEPSEEK_TIMEOUT=2 \
    PETROS_POLLINATIONS_ENABLED=true \
    PETROS_POLLINATIONS_TOKEN= \
    PETROS_POLLINATIONS_BASE=https://text.pollinations.ai \
    PETROS_POLLINATIONS_MODEL=openai-fast \
    PETROS_POLLINATIONS_REFERRER=aipetros-xyz \
    PETROS_DUCKDUCKGO_ENABLED=false \
    PETROS_AIHORDE_ENABLED=true \
    PETROS_AIHORDE_BASE=https://aihorde.net/api/v2 \
    PETROS_AIHORDE_API_KEY=0000000000 \
    PETROS_AIHORDE_MODEL=aihorde-auto \
    PETROS_AIHORDE_TIMEOUT=120 \
    PETROS_AIHORDE_POLL_INTERVAL=2 \
    PETROS_AIHORDE_MAX_CONTEXT=4096 \
    PETROS_AIFREE_ENABLED=false \
    PETROS_POLLINATIONS_GATEWAY_BASE= \
    PETROS_FREE_GATEWAY_BASE= \
    PETROS_MAX_ATTEMPTS=3 \
    PETROS_ROUTER_ENABLED=false \
    PETROS_FAILURE_THRESHOLD=2 \
    PETROS_DOCS_ENABLED=false \
    PETROS_RATE_LIMIT_PER_MINUTE=0 \
    PETROS_GUARD_ENABLED=false PETROS_HIDE_INTERNAL_DETAILS=false \
    DEEPSEEK_API_KEY= NVIDIA_API_KEY= GEMINI_API_KEY= OPENROUTER_API_KEY= \
    POLLINATIONS_TOKEN= AIGAMERIA_POLLINATIONS_TOKEN= FREE_LLM_BASE_URL= FREE_LLM_API_KEY= \
    FREECODE_API_KEY= FREECODE_TOKEN= KILO_API_KEY= \
    "$APP_DIR/venv/bin/python" -m uvicorn app.main:app --host 127.0.0.1 --port "$FAIL_PORT" --log-level warning
) > "$FAIL_LOG" 2>&1 &
FAIL_PID=$!
ok=0
for i in $(seq 1 30); do
  if curl -fsS -m 2 "http://127.0.0.1:$FAIL_PORT/health" >/dev/null 2>&1; then ok=1; break; fi
  sleep 1
done
if [ "$ok" != "1" ]; then
  echo "failover instance did not start" >&2
  tail -20 "$FAIL_LOG" >&2 || true
  exit 1
fi
FAIL_CODE=$(curl -sS -m 120 -o /tmp/aipetros-failover.json -w '%{http_code}' \
  "http://127.0.0.1:$FAIL_PORT/v1/chat/completions" \
  -H 'Authorization: Bearer sk-failover-test-key' -H 'Content-Type: application/json' \
  -d '{"model":"petros-auto","messages":[{"role":"user","content":"Say ok for the failover test."}],"max_tokens":32}' || true)
echo "failover chat http=$FAIL_CODE"
if [ "$FAIL_CODE" != "200" ]; then
  echo "failover body: $(head -c 600 /tmp/aipetros-failover.json 2>/dev/null)"
  tail -30 "$FAIL_LOG" || true
fi
curl -sS -m 10 "http://127.0.0.1:$FAIL_PORT/admin/usage" -H 'X-Admin-Token: failover-admin-token' > /tmp/aipetros-failover-usage.json || true
kill "$FAIL_PID" 2>/dev/null || true
wait "$FAIL_PID" 2>/dev/null || true
FAIL_PID=""
test "$FAIL_CODE" = "200"
python3 - <<'PY'
import json
data = json.load(open('/tmp/aipetros-failover.json'))
petros = data.get('petros') or {}
content = ((data.get('choices') or [{}])[0].get('message') or {}).get('content') or ''
failover_from = petros.get('failover_from') or []
attempts_meta = petros.get('attempts')
raw = open('/tmp/aipetros-failover.json').read()
assert petros.get('provider') in {'pollinations', 'aihorde'}, petros
assert any(str(x).startswith('deepseek:') for x in failover_from), failover_from
assert int(attempts_meta or 0) >= 2, attempts_meta
assert content.strip(), 'empty answer after failover'
assert 'sk-test-failover-not-real' not in raw, 'credential leaked in response'
usage = json.load(open('/tmp/aipetros-failover-usage.json'))
attempts = ((usage.get('recent') or [{}])[-1]).get('attempts') or []
assert any(a.get('provider') == 'deepseek' and not a.get('ok') for a in attempts), attempts
print('failover PASS: provider=' + str(petros.get('provider')) +
      ' failover_from=' + str(failover_from) +
      ' attempts=' + str(attempts_meta) +
      ' failed candidate recorded in ledger; no credential in response')
PY

echo "=== deployment metadata"
python3 - "$SOURCE_COMMIT" "$SOURCE_SUBJECT" "$BACKUP_DIR" <<'PY'
import pathlib, sys
commit, subject, backup = sys.argv[1], sys.argv[2], sys.argv[3]
meta = f"""# Petros Token Pools on aipetros.xyz

- Source repository: {pathlib.Path('/opt/petros-aipetros/app')}
- Source mirror: https://github.com/pedrammokarrami/Petros-Token-Pools-ci.git
- Commit: {commit} ({subject})
- Deployment directory: /opt/petros-aipetros
- Application directory: /opt/petros-aipetros/app
- Python venv: /opt/petros-aipetros/venv
- Internal port: 8098 (127.0.0.1)
- Dedicated Redis: 127.0.0.1:8102
- systemd services: petros-aipetros.service, petros-aipetros-redis.service
- Public Base URL: https://aipetros.xyz/v1 (open: no API key required)
- Credentials (root only, mode 600): /opt/petros-aipetros/credentials.txt
- Backup of this deployment: {backup}
- Rollback: sudo bash {backup}/rollback.sh
"""
p = pathlib.Path('/opt/petros-aipetros/DEPLOYMENT.md')
p.write_text(meta, encoding='utf-8')
p.chmod(0o644)
print('wrote /opt/petros-aipetros/DEPLOYMENT.md')
PY

echo "=== AIGAMERIA protection check"
AFTER_AIGAMERIA_SHA=$(sha256sum /etc/nginx/sites-enabled/aigameria | awk '{print $1}')
test "$BEFORE_AIGAMERIA_SHA" = "$AFTER_AIGAMERIA_SHA"
AFTER_PETROS_HEALTH=$(curl -fsS -m 5 http://127.0.0.1:8097/health || true)
AFTER_DOCKER_NAMES=$(docker ps --format '{{.Names}}' | sort | tr '\n' ' ')
test "$BEFORE_DOCKER_NAMES" = "$AFTER_DOCKER_NAMES"
python3 - "$BEFORE_PETROS_HEALTH" "$AFTER_PETROS_HEALTH" <<'PY'
import json, sys
before = json.loads(sys.argv[1]) if sys.argv[1].strip() else {}
after = json.loads(sys.argv[2]) if sys.argv[2].strip() else {}
assert before.get('status') == 'ok' and after.get('status') == 'ok'
assert before.get('service') == after.get('service') == 'petros-token-pools'
print('AIGAMERIA protection PASS: aigameria vhost unchanged, existing petros health ok, container set unchanged')
PY

echo "=== service status and logs"
systemctl is-active petros-aipetros.service
systemctl is-enabled petros-aipetros.service
systemctl is-active petros-aipetros-redis.service
systemctl is-enabled petros-aipetros-redis.service
APP_PID=$(systemctl show -p MainPID --value petros-aipetros.service)
ps -o pid,rss,%cpu,comm -p "$APP_PID" || true
echo "app MemoryCurrent=$(systemctl show -p MemoryCurrent --value petros-aipetros.service)"
echo "redis MemoryCurrent=$(systemctl show -p MemoryCurrent --value petros-aipetros-redis.service)"
free -m | head -3
journalctl -u petros-aipetros.service --since "-15 min" --no-pager | tail -12
journalctl -u petros-aipetros-redis.service --since "-15 min" --no-pager | tail -5

echo "=== install PASS"
