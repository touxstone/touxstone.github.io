(() => {
  const fragment = window.location.hash.slice(1);
  if (!fragment.startsWith('comment_session=')) return;

  const token = fragment.slice('comment_session='.length);
  window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return;

  try {
    window.sessionStorage.setItem('comment_session', token);
  } catch {
    // Login cannot be retained when browser storage is unavailable.
  }
})();
