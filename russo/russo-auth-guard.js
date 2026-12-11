(() => {
  const params = new URLSearchParams(location.search);
  const isSuiteEntry = params.get('suite') === 'production';
  const showStatus = message => {
    let status = document.getElementById('russo-session-status');
    if (!status) {
      status = document.createElement('p');
      status.id = 'russo-session-status';
      status.setAttribute('role', 'status');
      (document.querySelector('main') || document.body).prepend(status);
    }
    status.textContent = message;
  };
  const renderSuiteReturn = () => {
    const bar = document.getElementById('suite-return-bar');
    if (bar) bar.classList.toggle('hidden', !isSuiteEntry);
  };
  const verify = async () => {
    const access = window.DoseSupplierAccess;
    if (!access || access.isFilePreview()) return;
    if (access.isE2E()) return;
    try {
      const session = await access.resolveSession();
      if (!session) showStatus('Consulta il menu. Accedi con Google per confermare il tuo ordine.');
      else if (!(await access.canAccessSupplier('russo', session))) showStatus('Questo account non è abilitato agli ordini Russo. Usa il login per cambiare account.');
    } catch (error) {
      showStatus('Sessione non disponibile. Riprova il login Google: il carrello resta su questa pagina.');
    }
  };
  const bootstrap = () => {
    renderSuiteReturn();
    verify();
  };
  document.readyState === 'loading'
    ? document.addEventListener('DOMContentLoaded', bootstrap, { once:true })
    : bootstrap();
})();
