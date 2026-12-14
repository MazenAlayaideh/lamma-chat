/* Lamma - the login page */
'use strict';

const $ = (id) => document.getElementById(id);
const form = $('form'), errorBox = $('error'), waitBox = $('wait'), submit = $('submit');
const langBtn = $('lang-btn'), langMenu = $('lang-menu'), showBtn = $('show'), password = $('password');

$('lang-icon').replaceWith(icon('globe'));
$('lang-chev').replaceWith(icon('down', 'small'));
showBtn.append(icon('eye'));

const refreshGlobe = EARTH.start($('globe'), '/static/img/earth.jpg');

// ---------- Language menu ----------

function renderLanguage() {
  translatePage();
  $('lang-name').textContent = I18N.nameOf(I18N.lang);
  langBtn.setAttribute('aria-label', `${t('langLabel')}: ${I18N.nameOf(I18N.lang)}`);
  langMenu.setAttribute('aria-label', t('langLabel'));
  const shown = showBtn.getAttribute('aria-pressed') === 'true';
  showBtn.setAttribute('aria-label', t(shown ? 'hide' : 'show'));
  langMenu.replaceChildren(...I18N.codes.map((code) =>
    h('button', {
      type: 'button', class: 'lang-item', role: 'menuitemradio', lang: code,
      'aria-checked': code === I18N.lang ? 'true' : 'false',
      onClick: () => { I18N.set(code); closeMenu(); renderLanguage(); refreshGlobe(); },
    }, h('span', {}, I18N.nameOf(code)), icon('check'))));
}

function openMenu() {
  langMenu.hidden = false;
  langBtn.setAttribute('aria-expanded', 'true');
  (langMenu.querySelector('[aria-checked="true"]') || langMenu.firstChild).focus();
}
function closeMenu(focusButton) {
  langMenu.hidden = true;
  langBtn.setAttribute('aria-expanded', 'false');
  if (focusButton) langBtn.focus();
}
langBtn.addEventListener('click', () => (langMenu.hidden ? openMenu() : closeMenu()));
document.addEventListener('click', (e) => { if (!langMenu.hidden && !e.target.closest('.login-top')) closeMenu(); });
langMenu.addEventListener('keydown', (e) => {
  const items = [...langMenu.children], i = items.indexOf(document.activeElement);
  if (e.key === 'Escape') closeMenu(true);
  else if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
});

// ---------- Show / hide password ----------

showBtn.addEventListener('click', () => {
  const show = password.type === 'password';
  password.type = show ? 'text' : 'password';
  showBtn.setAttribute('aria-pressed', String(show));
  showBtn.setAttribute('aria-label', t(show ? 'hide' : 'show'));
  showBtn.replaceChildren(icon(show ? 'eyeOff' : 'eye'));
});

// ---------- Logging in ----------

function showError(key) {
  errorBox.textContent = t(key);
  errorBox.hidden = false;
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  errorBox.hidden = true;
  const username = $('username').value.trim();
  if (!username || !password.value) return showError('wrongLogin');
  submit.disabled = true;
  submit.textContent = t('loggingIn');
  // Free hosting sleeps when nobody uses it; the first visit can take a while
  const slow = setTimeout(() => { waitBox.textContent = t('waking'); waitBox.hidden = false; }, 4000);
  try {
    const res = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password: password.value }),
    });
    if (res.ok) {
      location.replace('/');
      return;
    }
    showError(res.status === 429 ? 'tooMany' : res.status === 401 ? 'wrongLogin' : 'somethingWrong');
  } catch (err) {
    showError('cantReach');
  } finally {
    clearTimeout(slow);
    waitBox.hidden = true;
    submit.disabled = false;
    submit.textContent = t('login');
  }
});

renderLanguage();
