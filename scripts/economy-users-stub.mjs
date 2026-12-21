import http from 'node:http';

/**
 * A stand-in for the AIGAMERIA users API, only for the acceptance run.
 *
 * The economy service verifies an account session with
 * `GET /api/v1/users/session?token=<token>` and reads
 * `data.profile.email` or `data.profile.username` from the answer. The real
 * users API lives in another service; this stub gives the acceptance run two
 * fixed signed-in accounts and refuses every other token.
 *
 * Usage: node scripts/economy-users-stub.mjs
 * Env: ECONOMY_USERS_STUB_PORT (default 8098)
 */

const port = Number(process.env.ECONOMY_USERS_STUB_PORT || 8098);
const HOST = '127.0.0.1';

// The two accounts the acceptance signs in as. The tokens are fixed test
// credentials, not secrets: the stub answers nothing without a matching token.
const TOKENS = {
  'ci-sponsor-token': 'sponsor@economy.test',
  'ci-member-token': 'member@economy.test',
  'ci-third-token': 'third@economy.test',
};

function send(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(text),
    'cache-control': 'no-store',
  });
  res.end(text);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', `http://${HOST}:${port}`);
  if (req.method === 'GET' && url.pathname === '/api/v1/users/session') {
    const token = String(url.searchParams.get('token') || '');
    const email = TOKENS[token];
    if (!email) {
      send(res, 401, { error: 'The account session was not accepted.' });
      return;
    }
    send(res, 200, { data: { profile: { email } } });
    return;
  }
  if (req.method === 'GET' && url.pathname === '/health') {
    send(res, 200, { ok: true, tokens: Object.keys(TOKENS).length });
    return;
  }
  send(res, 404, { error: 'Not found' });
});

server.listen(port, HOST, () => {
  console.log(`[economy-users-stub] the stand-in users API answers on http://${HOST}:${port}/api/v1/users/session`);
});
