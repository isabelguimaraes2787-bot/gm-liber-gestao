const profiles = {admin:'Administrador',operador:'Operador',leitura:'Consulta'};
const esc = (value) => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const megabyte = 1024 ** 2;
const number = new Intl.NumberFormat('pt-BR',{maximumFractionDigits:1});
const dateTime = new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Belem'});
const options = (selected='operador') => ['operador','leitura','admin'].map(profile =>
  '<option value="' + profile + '"' + (profile===selected?' selected':'') + '>' + profiles[profile] + '</option>').join('');

export const profileLabel = profile => profiles[profile] ?? '';

function storageSummary(data) {
  const used = Number(data.armazenamento.bytes);
  const limit = data.limite_bytes ? Number(data.limite_bytes) : null;
  const percent = limit ? used / limit * 100 : 0;
  const warning = percent >= 100 ? 'O uso já atingiu o limite acompanhado.' :
    percent >= 80 ? 'O armazenamento está próximo do limite acompanhado.' : '';
  return '<section class="panel admin-section"><h2>Armazenamento</h2><p class="admin-metric">' +
    number.format(used/megabyte) + ' MB</p><p class="meta">' + number.format(data.armazenamento.arquivos) +
    ' arquivo(s) no armazenamento privado.</p>' +
    (limit ? '<progress aria-label="Uso do limite de armazenamento" value="' + Math.min(percent,100) +
      '" max="100"></progress><p class="meta">' + number.format(percent) + '% de ' + number.format(limit/megabyte) + ' MB</p>' : '') +
    (warning ? '<p class="admin-warning" role="status">' + warning + '</p>' : '') +
    '<form data-admin-form="quota"><label>Limite acompanhado (MB)<input name="limite" type="number" min="1" max="100000000" step="any" value="' +
    (limit ? limit/megabyte : '') + '" placeholder="Informe a cota do seu plano"></label><button type="submit">Salvar limite</button></form></section>';
}

function memberList(members,selfEmail) {
  return '<section class="panel admin-section"><h2>Equipe</h2><ul class="member-list">' + members.map(member => {
    const email = esc(member.email || 'Conta sem e-mail');
    if (member.email === selfEmail) {
      return '<li><strong>' + email + '</strong><span class="meta">Sua conta · ' + esc(profileLabel(member.perfil)) + '</span></li>';
    }
    return '<li><form data-admin-form="member" data-id="' + esc(member.id) + '" data-profile="' + esc(member.perfil) + '" data-active="' + Boolean(member.ativo) + '"><strong>' + email +
      '</strong><label>Perfil<select name="perfil">' + options(member.perfil) + '</select></label>' +
      '<label><span><input type="checkbox" name="ativo"' + (member.ativo?' checked':'') + '> Acesso ativo</span></label>' +
      '<button type="submit">Salvar acesso</button>' +
      (member.ativo ? '<button type="submit" name="operation" value="reset">Enviar link de nova senha</button>' : '') + '</form></li>';
  }).join('') + '</ul></section>';
}

export function adminView(data,error) {
  if (!data) return '<section class="panel"><p role="status">' + esc(error || 'Carregando administração…') +
    '</p>' + (error?'<button type="button" data-action="reload-admin">Tentar novamente</button>':'') + '</section>';
  const last = data.rotina;
  return '<div class="admin-overview">' + storageSummary(data) +
    '<section class="panel admin-section"><h2>Rotina de lembretes</h2>' +
    (last ? '<p class="admin-metric">' + number.format(last.prontos) + ' pronto(s)</p><p class="meta">' +
      number.format(last.revisar) + ' para revisar na última conferência.</p><p class="meta">Executada em ' +
      esc(dateTime.format(new Date(last.executado_em))) + '</p>' :
      '<p class="meta">A rotina ainda não registrou uma execução.</p>') + '</section></div>' +
    '<section class="panel admin-section"><h2>Cadastrar usuário</h2>' +
    (data.invite?.enabled === false ? '<p class="admin-warning">O cadastro depende da chave secreta do Supabase no servidor.</p>' : '') +
    '<form data-admin-form="invite" class="invite-form">' +
    '<label>E-mail<input name="email" type="email" autocomplete="off" required></label>' +
    '<label>Perfil<select name="perfil">' + options() + '</select></label>' +
    '<button class="primary" type="submit"' + (data.invite?.enabled===false?' disabled':'') + '>Adicionar usuário</button></form>' +
    '<div class="role-notes"><p><strong>Operador</strong> atualiza os registros, anexa documentos e registra o envio de lembretes.</p>' +
    '<p><strong>Consulta</strong> visualiza cadastros, documentos e relatórios.</p>' +
    '<p><strong>Administrador</strong> também gerencia a equipe, as importações e os avisos de armazenamento.</p></div></section>' +
    memberList(data.membros,data.selfEmail);
}

export async function saveAdminForm(cloud,form,submitter) {
  const fields = new FormData(form);
  switch (form.dataset.adminForm) {
    case 'invite': {
      const result = await cloud.invite(fields.get('email'),fields.get('perfil'));
      return result.invited ? 'Usuário cadastrado. O convite foi enviado por e-mail.' : 'Usuário cadastrado no painel.';
    }
    case 'member': {
      if (submitter?.value === 'reset') {
        if (!confirm('Enviar um link de redefinição de senha para esta conta?')) return '';
        await cloud.resetMemberPassword(form.dataset.id);
        return 'Solicitação de redefinição enviada ao Supabase.';
      }
      const profile = fields.get('perfil');
      const active = fields.has('ativo');
      if (profile === 'admin' && form.dataset.profile !== 'admin' && !confirm('Conceder acesso de administrador a esta conta?')) return '';
      if (!active && form.dataset.active === 'true' && !confirm('Bloquear o acesso desta conta ao painel?')) return '';
      await cloud.updateMember(form.dataset.id,profile,active);
      return 'Acesso atualizado.';
    }
    case 'quota': {
      const input = fields.get('limite');
      await cloud.setStorageLimit(input ? Math.round(Number(input)*megabyte) : null);
      return 'Limite de acompanhamento atualizado.';
    }
  }
}
