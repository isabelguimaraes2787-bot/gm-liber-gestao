export function bindPasswordForms(cloud, onPasswordUpdated) {
  const loginForm = document.getElementById('loginForm');
  const recoveryForm = document.getElementById('recoverForm');
  const passwordForm = document.getElementById('newPasswordForm');
  const notice = document.getElementById('loginFeedback');
  const show = form => {
    for (const item of [loginForm,recoveryForm,passwordForm]) item.hidden = item !== form;
  };

  document.getElementById('recoverOpen').onclick = () => {
    recoveryForm.elements.email.value = loginForm.elements.email.value;
    notice.textContent = '';
    show(recoveryForm);
    recoveryForm.elements.email.focus();
  };
  for (const button of document.querySelectorAll('[data-return-login]')) button.onclick = () => {
    cloud.discardPasswordLink();
    show(loginForm);
    notice.textContent = '';
    loginForm.elements.email.focus();
  };
  recoveryForm.onsubmit = async event => {
    event.preventDefault();
    const button = event.submitter;
    button.disabled = true;
    try {
      await cloud.requestPassword(recoveryForm.elements.email.value.trim());
      notice.textContent = 'Se o e-mail estiver cadastrado, você receberá um link para redefinir a senha.';
    } catch {
      notice.textContent = 'Não foi possível solicitar a recuperação agora. Tente novamente mais tarde.';
    } finally { button.disabled = false; }
  };
  passwordForm.onsubmit = async event => {
    event.preventDefault();
    const {password, confirmation} = passwordForm.elements;
    if (password.value !== confirmation.value) {
      notice.textContent = 'As senhas precisam ser iguais.';
      confirmation.focus();
      return;
    }
    const button = event.submitter;
    button.disabled = true;
    try {
      await cloud.updatePassword(password.value);
      passwordForm.reset();
      show(loginForm);
      notice.textContent = 'Senha salva. Entre com a nova senha.';
      onPasswordUpdated();
    } catch(error) {
      notice.textContent = error.message || 'Não foi possível salvar a senha.';
    } finally { button.disabled = false; }
  };
  return {
    showLogin: () => show(loginForm),
    showNewPassword: () => {
      show(passwordForm);
      notice.textContent = 'Defina sua nova senha para acessar o painel.';
      passwordForm.elements.password.focus();
    }
  };
}

export function bindAccountDialog(cloud) {
  const byId = id => document.getElementById(id);
  const dialog = byId('accountDialog');
  const form = byId('changePasswordForm');
  const notice = byId('changePasswordStatus');
  byId('accountOpen').onclick = () => {
    form.reset();
    notice.textContent = '';
    byId('accountEmail').textContent = cloud.accountEmail();
    dialog.showModal();
  };
  byId('accountClose').onclick = () => dialog.close();
  dialog.onclose = () => form.reset();
  form.onsubmit = async event => {
    event.preventDefault();
    const {currentPassword,newPassword,confirmation} = form.elements;
    if (newPassword.value !== confirmation.value || newPassword.value === currentPassword.value) {
      notice.textContent = newPassword.value === currentPassword.value ? 'Escolha uma senha diferente da atual.' : 'As senhas novas precisam ser iguais.';
      return;
    }
    const button = event.submitter;
    button.disabled = true;
    notice.textContent = 'Salvando…';
    try {
      await cloud.changePassword(currentPassword.value,newPassword.value);
      form.reset();
      notice.textContent = 'Sua senha foi alterada.';
    } catch(error) { notice.textContent = error.message; }
    finally { button.disabled = false; }
  };
}