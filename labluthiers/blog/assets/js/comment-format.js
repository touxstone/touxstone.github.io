(() => {
  const renderer = typeof window.markdownit === 'function'
    ? window.markdownit({ html: false, linkify: false, breaks: true }).disable('image')
    : null;

  window.commentFormat = {
    renderInto(container, text) {
      if (!renderer || !window.DOMPurify?.isSupported) {
        container.style.whiteSpace = 'pre-wrap';
        container.textContent = text;
        return;
      }
      container.style.whiteSpace = '';
      const fragment = window.DOMPurify.sanitize(renderer.render(text), {
        RETURN_DOM_FRAGMENT: true,
        ALLOWED_TAGS: ['p', 'br', 'strong', 'em', 's', 'code', 'pre', 'blockquote', 'ul', 'ol', 'li', 'a'],
        ALLOWED_ATTR: ['href', 'title']
      });
      for (const link of fragment.querySelectorAll('a[href]')) {
        try {
          const target = new URL(link.getAttribute('href'));
          if (!['https:', 'http:', 'mailto:'].includes(target.protocol)) throw new Error('scheme');
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
        } catch { link.removeAttribute('href'); }
      }
      container.replaceChildren(fragment);
    }
  };
})();
