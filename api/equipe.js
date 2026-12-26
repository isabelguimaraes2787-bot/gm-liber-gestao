module.exports = async function manageTeam(request,response) {
  response.setHeader('Cache-Control','no-store');
  if (request.method !== 'POST') {
    response.setHeader('Allow','POST');
    return response.status(405).json({error:'Método indisponível.'});
  }

  const url = process.env.SUPABASE_URL?.trim().replace(/\/$/,'');
  const publishable = process.env.SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url) || !publishable?.startsWith('sb_publishable_')) {
    return response.status(503).json({error:'A conexão com o Supabase ainda não está configurada.'});
  }
  const token = request.headers.authorization;
  if (!/^Bearer [A-Za-z0-9_.-]+$/.test(token ?? '')) return response.status(401).json({error:'Entre no painel.'});
  let workspace;
  try {
    const result = await fetch(url + '/rest/v1/rpc/contexto_painel',{
      method:'POST',headers:{apikey:publishable,Authorization:token,'Content-Type':'application/json'},
      body:'{}',signal:AbortSignal.timeout(8000)
    });
    if ([401,403].includes(result.status)) return response.status(401).json({error:'Entre novamente no painel.'});
    if (!result.ok) return response.status(503).json({error:'O cadastro de equipe ainda não está disponível.'});
    [workspace] = await result.json();
  } catch { return response.status(502).json({error:'Não foi possível conferir seu acesso administrativo.'}); }
  if (workspace?.perfil !== 'admin') return response.status(403).json({error:'Acesso administrativo necessário.'});

  const key = process.env.SUPABASE_SECRET_KEY?.trim();
  if (!key?.startsWith('sb_secret_')) {
    return response.status(503).json({error:'Configure SUPABASE_SECRET_KEY no servidor para cadastrar usuários.'});
  }
  const {perfil} = request.body ?? {};
  const email = typeof request.body?.email === 'string' ? request.body.email.trim() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || !['operador','leitura'].includes(perfil)) {
    return response.status(400).json({error:'Informe um e-mail válido e selecione um perfil.'});
  }
  const origin = process.env.APP_ORIGIN?.trim().replace(/\/$/,'');
  if (!/^https:\/\/[a-z0-9.-]+(?::[0-9]+)?$/i.test(origin ?? '') &&
      !/^http:\/\/127\.0\.0\.1:[0-9]+$/.test(origin ?? '')) {
    return response.status(503).json({error:'Configure APP_ORIGIN com a URL do painel para enviar convites.'});
  }

  async function adminPost(route,body) {
    const result = await fetch(url + route,{
      method:'POST',headers:{apikey:key,'Content-Type':'application/json'},
      body:JSON.stringify(body),signal:AbortSignal.timeout(10000)
    });
    if (!result.ok) throw Object.assign(new Error('Falha na operação do Supabase.'),{status:result.status});
    const content = await result.text();
    return content ? JSON.parse(content) : null;
  }

  try {
    let id = await adminPost('/rest/v1/rpc/usuario_por_email',{p_email:email});
    let invited = false;
    if (!id) {
      const data = await adminPost('/auth/v1/invite?redirect_to=' + encodeURIComponent(origin + '/'),{email});
      id = data?.id ?? data?.user?.id;
      invited = true;
    }
    if (!id) return response.status(502).json({error:'O Supabase não retornou o novo usuário.'});
    await adminPost('/rest/v1/rpc/vincular_equipe',{p_owner:workspace.owner_id,p_user:id,p_perfil:perfil});
    return response.status(201).json({invited});
  } catch(error) {
    if (error.status === 409) return response.status(409).json({error:'Este usuário já tem vínculo. Confira a lista da equipe.'});
    if ([400,422,429].includes(error.status)) {
      return response.status(error.status).json({error:'O Supabase não aceitou o convite. Confira o e-mail, o SMTP e os limites de envio.'});
    }
    return response.status(502).json({error:'Não foi possível cadastrar o usuário agora.'});
  }
};
