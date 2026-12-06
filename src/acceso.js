import '@fontsource/gabarito/800.css';
import '@fontsource/figtree/400.css';
import '@fontsource/figtree/600.css';
import '@fontsource/figtree/700.css';
import './styles.css';
import './acceso.css';

const f = document.getElementById('f'), c = document.getElementById('c'), b = document.getElementById('b'), err = document.getElementById('err');
f.addEventListener('submit', async e => {
  e.preventDefault();
  err.hidden = true; b.disabled = true; b.textContent = 'Comprobando…';
  try {
    const r = await fetch('/api/acceso', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: c.value }) });
    const j = await r.json().catch(() => ({}));
    if (r.ok && j.ok) {
      document.body.classList.add('ok');
      setTimeout(() => location.replace('/'), 650);
      return;
    }
    err.textContent = j.error || 'No pudimos comprobar el código. Inténtalo de nuevo.';
  } catch { err.textContent = 'Sin conexión. Necesitas internet para entrar la primera vez.'; }
  err.hidden = false; b.disabled = false; b.textContent = 'Entrar'; c.select();
});
