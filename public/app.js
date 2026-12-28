// Everything works without this file. It only adds conveniences.
document.addEventListener('submit', (event) => {
  const text = event.target.dataset.confirm;
  if (text && !confirm(text)) event.preventDefault();
});

document.addEventListener('click', async (event) => {
  const button = event.target.closest('[data-copy], [data-copy-page]');
  if (!button) return;
  const link = button.dataset.copy ?? location.origin + location.pathname;
  try {
    await navigator.clipboard.writeText(link);
    const label = button.textContent;
    button.textContent = button.dataset.done;
    setTimeout(() => { button.textContent = label; }, 1500);
  } catch {
    // Clipboard access needs HTTPS or localhost, so show the link instead.
    prompt('', link);
  }
});

// Keep the leaderboard current, but never while someone is reading details.
if (document.querySelector('[data-live]')) {
  setInterval(async () => {
    const live = document.querySelector('[data-live]');
    if (document.hidden || live.querySelector('details[open]')) return;
    try {
      const response = await fetch(live.dataset.live || location.pathname);
      if (!response.ok || response.redirected) return;
      const next = new DOMParser().parseFromString(await response.text(), 'text/html').querySelector('[data-live]');
      if (next && !live.querySelector('details[open]')) live.replaceWith(next);
    } catch { /* offline: try again next time */ }
  }, 10000);
}
