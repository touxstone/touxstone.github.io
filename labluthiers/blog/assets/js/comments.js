(() => {
  const root = document.querySelector('[data-comments]');
  if (!root) return;
  const api = root.dataset.api;
  const post = root.dataset.post;
  const find = (selector) => root.querySelector(selector);
  const form = find('[data-comment-form]');
  const textarea = find('#comment-text');
  const submit = find('[data-comment-submit]');
  const discard = find('[data-comment-discard]');
  const status = find('[data-comment-status]');
  const account = find('[data-comment-account]');
  const login = find('[data-comment-login]');
  const logout = find('[data-comment-logout]');
  const list = find('[data-comment-list]');
  const thread = find('[data-discord-thread]');
  const moderation = find('[data-moderation]');
  const moderationStatus = find('[data-moderation-status]');
  const moderationList = find('[data-moderation-list]');
  const toolbar = find('[data-format-toolbar]');
  const preview = find('[data-comment-preview]');
  const previewContainer = find('[data-preview-container]');
  const key = `comment-draft:${location.pathname}`;
  let token = '';
  let user = null;
  let busy = false;
  let storageAvailable = true;
  let draft = { text: '', pending: null };

  try { token = sessionStorage.getItem('comment_session') || ''; } catch { /* Login will remain unavailable. */ }
  try {
    const saved = JSON.parse(localStorage.getItem(key) || 'null');
    if (saved && typeof saved.text === 'string') {
      draft.text = saved.text.slice(0, 1600);
      if (saved.pending && typeof saved.pending.text === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(saved.pending.id)) {
        draft.pending = { id: saved.pending.id, text: saved.pending.text.slice(0, 1600) };
        draft.text = draft.pending.text;
      }
    }
  } catch { storageAvailable = false; }
  textarea.value = draft.text;
  login.href = `${api}/api/auth/start?post=${encodeURIComponent(post)}`;

  function persist() {
    try {
      if (draft.text || draft.pending) localStorage.setItem(key, JSON.stringify(draft));
      else localStorage.removeItem(key);
    } catch { storageAvailable = false; }
  }
  function update() {
    textarea.readOnly = Boolean(draft.pending) || busy;
    submit.disabled = busy || !user;
    submit.textContent = busy ? 'Enviando…' : draft.pending ? 'Reintentar envío' : 'Enviar comentario';
    discard.disabled = busy;
    login.hidden = Boolean(user);
    logout.hidden = !user;
    account.textContent = user ? `Sesión: ${user.name}` : 'Inicia sesión con Discord para enviar.';
  }
  function message(text) { status.textContent = text; }
  function renderText(element, text) {
    if (window.commentFormat) window.commentFormat.renderInto(element, text);
    else { element.textContent = text; if (element.style) element.style.whiteSpace = 'pre-wrap'; }
  }
  function updatePreview() {
    if (!preview || !previewContainer) return;
    previewContainer.hidden = !textarea.value.trim();
    renderText(preview, textarea.value);
  }
  function moderationMessage(text) { if (moderationStatus) moderationStatus.textContent = text; }
  async function getSession() {
    if (!token) { update(); return; }
    try {
      const response = await fetch(`${api}/api/session`, { headers: { Authorization: `Bearer ${token}` } });
      if (!response.ok) throw new Error('session');
      user = (await response.json()).user;
      if (!user) { token = ''; sessionStorage.removeItem('comment_session'); }
    } catch { message('No se pudo comprobar la sesión. Inténtalo de nuevo más tarde.'); }
    update();
  }
  async function loadComments() {
    try {
      const response = await fetch(`${api}/api/comments?post=${encodeURIComponent(post)}`, token ? { headers: { Authorization: `Bearer ${token}` } } : {});
      if (!response.ok) throw new Error('comments');
      const data = await response.json();
      list.replaceChildren();
      if (!data.comments.length) list.textContent = 'Todavía no hay comentarios.';
      for (const comment of data.comments) {
        const item = document.createElement('article');
        const author = document.createElement('strong');
        const body = document.createElement('div');
        body.className = 'comment-content';
        item.className = 'comment-item';
        author.textContent = comment.author_name;
        renderText(body, comment.markdown);
        item.append(author, body);
        if ((user?.moderator || (user && comment.mine)) && /^[0-9a-f-]{36}$/i.test(comment.id)) {
          const button = document.createElement('button');
          button.type = 'button';
          button.textContent = 'Retirar comentario';
          button.addEventListener('click', () => removeComment(comment.id, button));
          item.append(button);
        }
        list.append(item);
      }
      if (data.discordUrl) {
        const target = new URL(data.discordUrl);
        if (target.protocol === 'https:' && target.hostname === 'discord.com' && target.pathname.startsWith('/channels/')) {
          thread.href = target.href;
          thread.hidden = false;
        }
      }
    } catch { list.textContent = 'No se pudieron cargar los comentarios.'; }
  }
  async function loadModeration() {
    if (!moderation || !moderationList) return;
    moderation.hidden = !user?.moderator;
    moderationList.replaceChildren();
    if (!user?.moderator) { moderationMessage(''); return; }
    try {
      const response = await fetch(`${api}/api/moderation?post=${encodeURIComponent(post)}`, { headers: { Authorization: `Bearer ${token}` } });
      if (!response.ok) throw new Error('moderation');
      const data = await response.json();
      if (!data.comments.length) { moderationMessage('No hay incidencias pendientes.'); return; }
      moderationMessage('Incidencias de este artículo:');
      const labels = { pending: 'Envío pendiente', failed: 'Envío rechazado', unknown: 'No se pudo confirmar la entrega en Discord. Revisa el hilo o busca en el foro; no se reenviará automáticamente.', delete_pending: 'Retirada de Discord pendiente' };
      for (const comment of data.comments) {
        const item = document.createElement('div');
        const heading = document.createElement('strong');
        const body = document.createElement('p');
        const state = document.createElement('p');
        heading.textContent = comment.author_name;
        body.textContent = comment.markdown;
        state.textContent = comment.discord_status === 'unknown' && comment.status === 'removed'
          ? 'Retirado del blog. No se pudo confirmar la copia en Discord; si la encuentras, compruébala para solicitar su retirada.'
          : labels[comment.discord_status] || 'Estado pendiente de revisión';
        item.append(heading, body, state);
        if (comment.discord_status === 'unknown' && /^[0-9a-f-]{36}$/i.test(comment.id)) {
          const button = document.createElement('button');
          button.type = 'button';
          button.textContent = 'Comprobar mensaje en Discord';
          button.addEventListener('click', () => confirmDiscord(comment.id, button));
          item.append(button);
        }
        if (comment.status === 'removed' && comment.discord_status === 'delete_pending' && /^[0-9a-f-]{36}$/i.test(comment.id)) {
          const button = document.createElement('button');
          button.type = 'button';
          button.textContent = 'Reintentar retirada en Discord';
          button.addEventListener('click', () => retryRemoval(comment.id, button));
          item.append(button);
          const confirm = document.createElement('button');
          confirm.type = 'button';
          confirm.textContent = 'Confirmar ausencia en Discord';
          confirm.addEventListener('click', () => confirmAbsence(comment.id, confirm));
          item.append(confirm);
        }
        moderationList.append(item);
      }
    } catch { moderationMessage('No se pudieron consultar las incidencias.'); }
  }
  async function confirmDiscord(id, button) {
    if (!user?.moderator) return;
    const link = window.prompt('Pega el enlace del mensaje correspondiente en Discord:');
    if (link === null) return;
    let parts;
    try {
      const parsed = new URL(link);
      if (parsed.protocol !== 'https:' || parsed.hostname !== 'discord.com' || parsed.username || parsed.password) throw new Error('link');
      parts = parsed.pathname.match(/^\/channels\/(\d{1,20})\/(\d{1,20})\/(\d{1,20})\/?$/);
      if (!parts) throw new Error('link');
    } catch { moderationMessage('El enlace de mensaje de Discord no es válido.'); return; }
    button.disabled = true;
    let resultMessage;
    try {
      const response = await fetch(`${api}/api/moderation/${encodeURIComponent(id)}/confirm-discord`, {
        method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ threadId: parts[2], messageId: parts[3] })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'No se pudo comprobar el mensaje.');
      resultMessage = result.discordStatus === 'sent' ? 'Mensaje confirmado en Discord.' :
        result.discordStatus === 'deleted' ? 'Mensaje confirmado y retirado de Discord.' : 'Mensaje confirmado; la retirada en Discord sigue pendiente.';
    } catch (error) { resultMessage = error.message || 'No se pudo comprobar el mensaje.'; }
    await loadComments();
    await loadModeration();
    moderationMessage(resultMessage);
  }
  async function removeComment(id, button) {
    if (!user || !window.confirm('Se retirará el comentario del blog y se solicitará borrar su copia en Discord. ¿Continuar?')) return;
    button.disabled = true;
    try {
      const response = await fetch(`${api}/api/comments/${encodeURIComponent(id)}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
      const result = await response.json();
      if (!response.ok || !result.removed) throw new Error(result.error || 'No se pudo confirmar la retirada.');
      message(result.discordStatus === 'deleted' ? 'Comentario retirado del blog y de Discord.' :
        result.discordStatus === 'not_sent' ? 'Comentario retirado del blog. No se había enviado a Discord.' :
        user.moderator ? 'Comentario retirado del blog. La retirada en Discord está pendiente; revísala en Moderación.' :
        'Comentario retirado del blog. La retirada en Discord está pendiente de revisión.');
    } catch { message('No se pudo confirmar la retirada. Comprueba el comentario y las incidencias antes de reintentar.'); }
    await loadComments();
    await loadModeration();
  }
  async function retryRemoval(id, button) {
    if (!user?.moderator || !window.confirm('¿Reintentar la retirada de la copia en Discord?')) return;
    button.disabled = true;
    let resultMessage;
    try {
      const response = await fetch(`${api}/api/moderation/${encodeURIComponent(id)}/retry-delete`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
      const result = await response.json();
      if (!response.ok) throw new Error('retry');
      resultMessage = result.discordStatus === 'deleted' ? 'Copia retirada de Discord.' : 'La retirada en Discord sigue pendiente.';
    } catch { resultMessage = 'No se pudo comprobar la retirada en Discord.'; }
    await loadModeration();
    moderationMessage(resultMessage);
  }
  async function confirmAbsence(id, button) {
    if (!user?.moderator || !window.confirm('Confirma solo si has revisado el foro y el hilo en Discord y has comprobado que el mensaje ya no está. Un error de acceso no confirma su ausencia. Se borrarán el comentario y sus eventos de la base activa. ¿Confirmar?')) return;
    button.disabled = true;
    let resultMessage;
    try {
      const response = await fetch(`${api}/api/moderation/${encodeURIComponent(id)}/confirm-absence`, {
        method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmed: true })
      });
      const result = await response.json();
      if (!response.ok || !result.resolved) throw new Error(result.error || 'No se pudo resolver la incidencia.');
      resultMessage = 'Ausencia confirmada; comentario y eventos retirados de la base activa.';
    } catch (error) { resultMessage = error.message || 'No se pudo resolver la incidencia.'; }
    await loadModeration();
    moderationMessage(resultMessage);
  }
  textarea.addEventListener('input', () => {
    draft.text = textarea.value;
    persist();
    updatePreview();
    if (!storageAvailable) message('No se puede guardar el borrador en este navegador.');
  });
  toolbar?.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-format]');
    if (!button || !toolbar.contains(button) || textarea.readOnly) return;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const selected = textarea.value.slice(start, end);
    let replacement;
    if (button.dataset.format === 'bold') replacement = `**${selected || 'texto'}**`;
    if (button.dataset.format === 'italic') replacement = `*${selected || 'texto'}*`;
    if (button.dataset.format === 'list' || button.dataset.format === 'quote') {
      const before = textarea.value.slice(0, start);
      const after = textarea.value.slice(end);
      const prefix = !before || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
      const suffix = !after || after.startsWith('\n') ? '' : '\n';
      const marker = button.dataset.format === 'list' ? '- ' : '> ';
      const fallback = button.dataset.format === 'list' ? 'elemento' : 'cita';
      replacement = prefix + (selected || fallback).split('\n').map((line) => marker + line).join('\n') + suffix;
    }
    if (button.dataset.format === 'link') {
      const input = window.prompt('Dirección del enlace (https://, http:// o mailto:):');
      if (input === null) return;
      try {
        const url = new URL(input.trim());
        if (!['https:', 'http:', 'mailto:'].includes(url.protocol)) throw new Error('scheme');
        replacement = `[${selected || 'enlace'}](${url.href.replaceAll('(', '%28').replaceAll(')', '%29')})`;
      } catch { message('La dirección del enlace no es válida.'); return; }
    }
    if (replacement === undefined) return;
    textarea.setRangeText(replacement, start, end, 'select');
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    textarea.focus();
  });
  discard.addEventListener('click', () => {
    if (draft.pending && !window.confirm('El envío podría haberse recibido. Descartar el borrador no elimina un comentario ya publicado. ¿Continuar?')) return;
    draft = { text: '', pending: null };
    textarea.value = '';
    persist();
    updatePreview();
    message('Borrador descartado.');
    update();
  });
  logout.addEventListener('click', async () => {
    try { await fetch(`${api}/api/session`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } }); } catch { /* Local sign-out still proceeds. */ }
    try { sessionStorage.removeItem('comment_session'); } catch { /* Storage may be disabled. */ }
    token = '';
    user = null;
    update();
    await loadComments();
    await loadModeration();
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy || !user) return;
    if (!draft.pending) {
      if (!textarea.value.trim()) return;
      try { draft.pending = { id: crypto.randomUUID(), text: textarea.value }; }
      catch { message('Este navegador no permite preparar el envío seguro.'); return; }
      draft.text = draft.pending.text;
      persist();
    }
    busy = true;
    update();
    message('Enviando comentario…');
    try {
      const response = await fetch(`${api}/api/comments`, {
        method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ postId: post, markdown: draft.pending.text, requestId: draft.pending.id })
      });
      const result = await response.json();
      if (response.status === 409 && result.code === 'COMMENT_REMOVED') {
        message('Este comentario fue retirado por moderación. Puedes descartar el borrador.');
        return;
      }
      if (!response.ok || !result.id) {
        if (response.status === 401) { user = null; token = ''; try { sessionStorage.removeItem('comment_session'); } catch {} }
        throw new Error(result.error || 'No se pudo confirmar el envío.');
      }
      draft = { text: '', pending: null };
      textarea.value = '';
      persist();
      updatePreview();
      message(result.status === 'removed' ? 'Este comentario fue retirado por moderación.' : 'Comentario recibido. Su copia en Discord puede tardar.');
      await loadComments();
      await loadModeration();
    } catch (error) {
      message(`${error.message || 'No se pudo confirmar el envío.'} ${storageAvailable ? 'Conservamos el borrador para reintentarlo.' : 'El borrador solo está disponible mientras esta página siga abierta.'}`);
    } finally { busy = false; update(); }
  });
  if (draft.pending) message('Hay un envío pendiente de confirmar. Puedes reintentarlo.');
  if (!storageAvailable) message('No se puede guardar el borrador en este navegador.');
  update();
  updatePreview();
  getSession().then(async () => { await loadComments(); await loadModeration(); });
})();
