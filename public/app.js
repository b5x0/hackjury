// Everything works without this file. It only adds conveniences.
for (const button of document.querySelectorAll('[data-copy-page]')) button.hidden = false;

document.addEventListener('click', async (event) => {
  const button = event.target.closest('[data-copy], [data-copy-page]');
  if (!button) return;
  event.preventDefault();
  const link = button.href ?? location.origin + location.pathname;
  try {
    await navigator.clipboard.writeText(link);
    if (button.dataset.label) return;
    button.dataset.label = button.textContent;
    button.setAttribute('aria-live', 'polite');
    button.textContent = button.dataset.done;
    setTimeout(() => { button.textContent = button.dataset.label; delete button.dataset.label; }, 1500);
  } catch {
    // Clipboard access needs HTTPS or localhost, so show the link instead.
    prompt('', link);
  }
});

// Keep the leaderboard current, but never while someone is reading details or using a link in it.
if (document.querySelector('[data-live]')) {
  setInterval(async () => {
    const live = document.querySelector('[data-live]');
    const busy = () => live.querySelector('details[open]') || live.contains(document.activeElement);
    if (document.hidden || busy()) return;
    try {
      const response = await fetch(live.dataset.live || location.pathname);
      if (!response.ok || response.redirected) return;
      const next = new DOMParser().parseFromString(await response.text(), 'text/html').querySelector('[data-live]');
      if (next && next.innerHTML !== live.innerHTML && !busy()) live.replaceWith(next);
    } catch { /* offline: try again next time */ }
  }, 10000);
}
