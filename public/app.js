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

// Until a deadline is set, suggest this device's own time zone instead of UTC.
const zone = document.querySelector('select[name=timezone]');
if (zone && !document.querySelector('input[name=deadline]').defaultValue) {
  const own = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if ([...zone.options].some((option) => option.value === own)) zone.value = own;
}

// Count down to the submission deadline. The server sends the time remaining,
// so a wrong clock on this device does not matter.
for (const countdown of document.querySelectorAll('[data-countdown]')) {
  const end = Date.now() + Number(countdown.dataset.countdown);
  const days = new Intl.NumberFormat(`${document.documentElement.lang}-u-nu-latn`, { style: 'unit', unit: 'day', unitDisplay: 'long' });
  const tick = () => {
    const left = Math.ceil((end - Date.now()) / 1000);
    if (left <= 0) {
      countdown.textContent = countdown.dataset.closed;
      return;
    }
    const clock = [left / 3600 % 24, left / 60 % 60, left % 60].map((n) => String(Math.floor(n)).padStart(2, '0')).join(':');
    const whole = Math.floor(left / 86_400);
    countdown.textContent = [countdown.dataset.label, whole ? days.format(whole) : '', clock].filter(Boolean).join(' ');
    setTimeout(tick, 1000);
  };
  tick();
}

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
