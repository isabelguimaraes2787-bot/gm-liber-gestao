const {timingSafeEqual} = require('node:crypto');

function authorized(header, secret) {
  if (typeof header !== 'string' || !secret) return false;
  const received = Buffer.from(header);
  const expected = Buffer.from('Bearer ' + secret);
  return received.length === expected.length && timingSafeEqual(received, expected);
}

module.exports = async function runReminders(request, response) {
  response.setHeader('Cache-Control', 'no-store');
  if (request.method !== 'GET') {
    response.setHeader('Allow', 'GET');
    return response.status(405).json({error: 'Método indisponível.'});
  }
  if (!authorized(request.headers.authorization, process.env.CRON_SECRET)) {
    return response.status(401).json({error: 'Acesso restrito.'});
  }

  const url = process.env.SUPABASE_URL?.trim().replace(/\/$/, '');
  const key = process.env.SUPABASE_SECRET_KEY?.trim();
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url) || !key?.startsWith('sb_secret_')) {
    return response.status(503).json({error: 'Configure a conexão da rotina com o Supabase.'});
  }

  async function rpc(name, data, query = '') {
    const result = await fetch(url + '/rest/v1/rpc/' + name + query, {
      method: 'POST',
      headers: {apikey: key, 'Content-Type': 'application/json'},
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(8000)
    });
    if (!result.ok) throw new Error(name + ' retornou HTTP ' + result.status);
    return result.json();
  }

  try {
    const {calculateReminders, reminderDay} = await import('../public/lembretes.mjs');
    const day = reminderDay();
    const pageSize = 100;
    let processed = 0;
    let changed = 0;
    for (let offset = 0; ; offset += pageSize) {
      const panels = await rpc('paineis_da_rotina',{},'?order=owner_id&limit=' + pageSize + '&offset=' + offset);
      for (const {owner_id,revision,data} of panels) {
        const rows = calculateReminders(data,day).filter(row => !row.sent);
        const ready = rows.filter(row => row.ready).length;
        const recorded = await rpc('registrar_rotina_lembretes',{
          p_owner:owner_id, p_revision:revision, p_day:day, p_ready:ready, p_review:rows.length-ready
        });
        if (recorded) processed++;
        else changed++;
      }
      if (panels.length < pageSize) break;
    }
    return response.status(200).json({day,processed,changed});
  } catch (error) {
    console.error('Rotina de lembretes:', error.message);
    return response.status(502).json({error: 'Falha ao executar a rotina de lembretes.'});
  }
};
