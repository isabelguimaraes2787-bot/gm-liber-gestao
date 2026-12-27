export const cloud = (() => {
  const sessionKey = 'gm-liber-session-v1';
  const bucket = 'painel-privado';
  let config;
  let session;
  let refreshing;
  let workspace;
  let passwordLink;

  async function responseValue(response) {
    const body = response.status === 204 ? null : await response.json().catch(() => null);
    if (!response.ok) throw Object.assign(new Error(body?.message || body?.msg || (typeof body?.error === 'string' && body.error) || 'Falha na conexão (HTTP ' + response.status + ').'), {status: Number(body?.statusCode) || response.status, code: body?.code || body?.error, retryAfter: Number(response.headers.get('Retry-After')) || 0});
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
    const link = new URLSearchParams(location.hash.slice(1));
    if (['recovery','invite'].includes(link.get('type')) && link.has('access_token')) {
      passwordLink = link.get('access_token');
      history.replaceState(null,'',location.pathname + location.search);
    }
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

  async function rpc(name, body = {}) {
    return responseValue(await request('/rest/v1/rpc/' + name,{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)
    }));
  }

  async function context() {
    const rows = await rpc('contexto_painel');
    [workspace] = rows ?? [];
    if (!workspace) throw new Error('Seu acesso ao painel ainda não foi habilitado.');
    return workspace;
  }

  function owner() {
    if (!workspace?.owner_id) throw new Error('O painel ainda não foi carregado.');
    return encodeURIComponent(workspace.owner_id);
  }

  async function invite(email,perfil) {
    const active = await getSession();
    return responseValue(await fetch('/api/equipe',{
      method:'POST',headers:{Authorization:'Bearer ' + active.access_token,'Content-Type':'application/json'},
      body:JSON.stringify({email,perfil}),cache:'no-store'
    }));
  }

  async function inviteStatus() {
    const active = await getSession();
    return responseValue(await fetch('/api/equipe',{
      headers:{Authorization:'Bearer ' + active.access_token},cache:'no-store'
    }));
  }

  async function changePassword(currentPassword, password) {
    const active = await getSession();
    if (!active.user?.email) throw new Error('Entre novamente para trocar a senha.');
    let verified;
    try {
      verified = await auth('token?grant_type=password',{email:active.user.email,password:currentPassword});
    } catch(error) {
      if (error.status === 400 || error.status === 401) throw new Error('A senha atual está incorreta.');
      throw error;
    }
    if (verified.user?.id !== active.user.id) throw new Error('Entre novamente para trocar a senha.');
    const headers = {apikey:config.key,Authorization:'Bearer ' + verified.access_token};
    try {
      const user = await responseValue(await fetch(config.url + '/auth/v1/user',{
        method:'PUT',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({password})
      }));
      remember({...verified,user});
    } catch(error) {
      await fetch(config.url + '/auth/v1/logout?scope=local',{method:'POST',headers}).catch(()=>{});
      throw error;
    }
  }

  async function requestPassword(email) {
    await auth('recover?redirect_to=' + encodeURIComponent(location.origin + '/'),{email});
  }

  async function updatePassword(password) {
    if (!passwordLink) throw new Error('Solicite um novo link para alterar sua senha.');
    const authorization = {apikey:config.key,Authorization:'Bearer ' + passwordLink};
    await responseValue(await fetch(config.url + '/auth/v1/user',{
      method:'PUT',headers:{...authorization,'Content-Type':'application/json'},body:JSON.stringify({password})
    }));
    passwordLink = null;
    remember(null);
    await fetch(config.url + '/auth/v1/logout?scope=local',{method:'POST',headers:authorization}).catch(()=>{});
  }

  const table = '/rest/v1/painel';
  let legacyTasks = [];
  async function load() {
    const rows = await responseValue(await request(table + '?select=state,revision&owner_id=eq.' + owner()));
    if (!rows?.length) throw new Error('Seu acesso ao painel ainda não foi habilitado.');
    legacyTasks = rows[0].state.tasks ?? [];
    return rows[0];
  }

  const taskTable = '/rest/v1/tarefas';
  const taskFields = 'id,name,priority,date,time,notes,done,revision';
  const readTask = row => ({...row,date:row.date ?? '',time:row.time?.slice(0,5) ?? ''});
  async function loadTasks(archived = false) {
    const tasks = [];
    let after = '';
    for (;;) {
      const route = taskTable + '?select=' + taskFields + (archived ? ',archived' : '&archived=eq.false') +
        '&owner_id=eq.' + owner() + '&order=id&limit=500' + (after ? '&id=gt.' + encodeURIComponent(after) : '');
      const rows = await responseValue(await request(route));
      tasks.push(...rows.map(readTask));
      if (rows.length < 500) return tasks;
      after = rows.at(-1).id;
    }
  }

  async function saveTask(task, previous, archive = false) {
    const {id,name,priority,date,time,notes,done} = task;
    const fields = {name,priority,date:date || null,time:time || null,notes,done};
    const route = taskTable + '?select=' + taskFields + (previous ?
      '&owner_id=eq.' + owner() + '&id=eq.' + encodeURIComponent(id) + '&revision=eq.' + previous.revision : '');
    const rows = await responseValue(await request(route,{
      method:previous ? 'PATCH' : 'POST',
      headers:{'Content-Type':'application/json',Prefer:'return=representation'},
      body:JSON.stringify(archive ? {archived:true} : previous ? fields : {...fields,id,owner_id:owner()})
    }));
    if (!rows?.length) throw new Error('A tarefa mudou em outro dispositivo. Confira a lista antes de tentar novamente.');
    return readTask(rows[0]);
  }

  async function loadReminderRun(day) {
    const rows = await responseValue(await request('/rest/v1/rotina_lembretes?select=dia,prontos,revisar&dia=eq.' + encodeURIComponent(day)));
    return rows[0] ?? null;
  }

  async function save(state, revision) {
    const route = table + '?select=revision&owner_id=eq.' + owner() + '&revision=eq.' + revision;
    const rows = await responseValue(await request(route, {
      method: 'PATCH',
      headers: {'Content-Type': 'application/json', Prefer: 'return=representation'},
      body: JSON.stringify({state:{...state,tasks:legacyTasks}, revision: revision + 1})
    }));
    if (!rows?.length) throw new Error('O painel foi alterado em outra aba ou aparelho. Recarregue a página antes de salvar.');
    return rows[0].revision;
  }

  async function objectRoute(key, operation = '') {
    const name = [workspace.owner_id, ...key.split('/')].map(encodeURIComponent).join('/');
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

  return {init,context,hasSession:()=>Boolean(session),hasPasswordLink:()=>Boolean(passwordLink),
    accountEmail:()=>session?.user?.email ?? '',discardPasswordLink:()=>{passwordLink=null;},signIn,signOut,requestPassword,updatePassword,changePassword,inviteStatus,
    load,loadTasks,saveTask,loadReminderRun,save,upload,download,remove,invite,
    recover:(p_revisao,p_state,p_tarefas,p_origem,p_resumo)=>rpc('recuperar_painel',{p_revisao,p_state,p_tarefas,p_origem,p_resumo}),
    loadAdmin:()=>rpc('administracao_painel'),setStorageLimit:p_bytes=>rpc('configurar_limite',{p_bytes}),
    resetMemberPassword:async p_user=>{
      const email = await rpc('email_redefinicao_membro',{p_user});
      await requestPassword(email);
    },
    updateMember:(p_user,p_perfil,p_ativo)=>rpc('editar_membro_painel',{p_user,p_perfil,p_ativo})};
})();

