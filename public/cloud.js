export const cloud = (() => {
  const sessionKey = 'gm-liber-session-v1';
  const bucket = 'painel-privado';
  let config;
  let session;
  let refreshing;

  async function responseValue(response) {
    const body = response.status === 204 ? null : await response.json().catch(() => null);
    if (!response.ok) throw Object.assign(new Error(body?.message || body?.msg || 'Falha na conexão (HTTP ' + response.status + ').'), {status: Number(body?.statusCode) || response.status, code: body?.code || body?.error, retryAfter: Number(response.headers.get('Retry-After')) || 0});
    return body;
  }

  function remember(value) {
    session = value ? {...value, expires_at: value.expires_at ?? Date.now() / 1000 + value.expires_in} : null;
    if (session) sessionStorage.setItem(sessionKey, JSON.stringify(session));
    else sessionStorage.removeItem(sessionKey);
    return session;
  }

  async function auth(route, body) {
    return responseValue(await fetch(config.url + '/auth/v1/' + route, {
      method: 'POST',
      headers: {apikey: config.key, 'Content-Type': 'application/json'},
      body: JSON.stringify(body)
    }));
  }

  async function getSession() {
    if (!session) throw new Error('Entre novamente para continuar.');
    if (session.expires_at > Date.now() / 1000 + 30) return session;
    refreshing ??= auth('token?grant_type=refresh_token', {refresh_token: session.refresh_token})
      .then(remember)
      .catch(error => {
        if ([400, 401, 403].includes(error.status)) remember(null);
        throw error;
      })
      .finally(() => { refreshing = null; });
    return refreshing;
  }

  async function request(route, options = {}) {
    const active = await getSession();
    return fetch(config.url + route, {
      ...options,
      headers: {...options.headers, apikey: config.key, Authorization: 'Bearer ' + active.access_token},
      cache: 'no-store'
    });
  }

  async function init() {
    config = await responseValue(await fetch('/api/config', {cache: 'no-store'}));
    try { session = JSON.parse(sessionStorage.getItem(sessionKey)); }
    catch { remember(null); }
    return Boolean(config?.url && config?.key);
  }

  async function signIn(email, password) {
    remember(await auth('token?grant_type=password', {email, password}));
  }

  async function signOut() {
    try { if (session) await request('/auth/v1/logout?scope=local', {method: 'POST'}); }
    finally { remember(null); location.reload(); }
  }

  const table = '/rest/v1/painel';
  async function load() {
    const active = await getSession();
    const rows = await responseValue(await request(table + '?select=state,revision&owner_id=eq.' + encodeURIComponent(active.user.id)));
    if (!rows?.length) throw new Error('Seu acesso ao painel ainda não foi habilitado.');
    return rows[0];
  }

  async function save(state, revision) {
    const active = await getSession();
    const route = table + '?select=revision&owner_id=eq.' + encodeURIComponent(active.user.id) + '&revision=eq.' + revision;
    const rows = await responseValue(await request(route, {
      method: 'PATCH',
      headers: {'Content-Type': 'application/json', Prefer: 'return=representation'},
      body: JSON.stringify({state, revision: revision + 1})
    }));
    if (!rows?.length) throw new Error('O painel foi alterado em outra aba ou aparelho. Recarregue a página antes de salvar.');
    return rows[0].revision;
  }

  async function objectRoute(key, operation = '') {
    const active = await getSession();
    const name = [active.user.id, ...key.split('/')].map(encodeURIComponent).join('/');
    return '/storage/v1/object/' + operation + bucket + '/' + name;
  }

  async function upload(key, blob, {reuse = false} = {}) {
    const route = await objectRoute(key);
    for (let attempt = 0; ; attempt++) {
      try {
        await responseValue(await request(route, {
          method: 'POST', headers: {'Content-Type': blob.type, 'x-upsert': 'false'}, body: blob
        }));
        return;
      } catch (error) {
        const duplicate = error.status === 409 || ['Duplicate','ResourceAlreadyExists'].includes(error.code);
        if (duplicate && (reuse || attempt > 0)) {
          const saved = await download(key);
          if (saved.size === blob.size) {
            const [expected, actual] = await Promise.all([blob.arrayBuffer(),saved.arrayBuffer()]);
            const stored = new Uint8Array(actual);
            if (new Uint8Array(expected).every((byte,index) => byte === stored[index])) return;
          }
        }
        const temporary = error instanceof TypeError || [408,425,429].includes(error.status) || error.status >= 500;
        if (!temporary || attempt >= 5) throw error;
        const delay = Math.min(30000,Math.max(1000 * 2 ** attempt,error.retryAfter * 1000 || 0));
        await new Promise(resolve => setTimeout(resolve,delay));
      }
    }
  }

  async function download(key) {
    const response = await request(await objectRoute(key, 'authenticated/'));
    if (!response.ok) await responseValue(response);
    return response.blob();
  }

  async function remove(key) {
    await responseValue(await request(await objectRoute(key), {method: 'DELETE'}));
  }

  return {init, hasSession: () => Boolean(session), signIn, signOut, load, save, upload, download, remove};
})();

