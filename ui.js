// Utilidades de interface compartilhadas pelas duas telas.

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
// Escapa qualquer texto vindo do usuário antes de ir para o HTML.
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

// Template tag: interpola valores sempre escapados; use raw() para HTML confiável.
const RAW = Symbol('raw');
export const raw = (html) => ({ [RAW]: String(html) });
export function html(strings, ...values) {
  let out = strings[0];
  values.forEach((v, i) => {
    if (Array.isArray(v)) out += v.map((x) => (x && x[RAW] !== undefined ? x[RAW] : esc(x))).join('');
    else if (v && v[RAW] !== undefined) out += v[RAW];
    else if (v === false || v === null || v === undefined) out += '';
    else out += esc(v);
    out += strings[i + 1];
  });
  return raw(out);
}
export const toHtml = (r) => (r && r[RAW] !== undefined ? r[RAW] : esc(r));

export function setHtml(el, content) {
  el.innerHTML = toHtml(content);
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export const reducedMotion = () =>
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- Avisos ----------

export function announce(text) {
  const live = document.getElementById('live');
  if (!live) return;
  live.textContent = '';
  setTimeout(() => { live.textContent = text; }, 50);
}

let toastTimer;
export function toast(text, kind = 'ok') {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = text;
  el.dataset.kind = kind;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 4000);
}

// ---------- Diálogos (usa <dialog> nativo) ----------

export function dialog({ title, body, confirm = 'Confirmar', cancel = 'Cancelar', danger = false, requireCheck = '', input = null }) {
  return new Promise((resolve) => {
    const d = document.createElement('dialog');
    d.className = 'dialog';
    d.setAttribute('aria-labelledby', 'dlg-title');
    d.innerHTML = toHtml(html`
      <form method="dialog" class="dialog__form">
        <h2 class="dialog__title" id="dlg-title">${title}</h2>
        <div class="dialog__body">${body}</div>
        ${input ? html`<label class="field"><span class="field__label">${input.label}</span>
          <input class="input" name="value" value="${input.value || ''}" maxlength="${input.maxlength || 80}" autocomplete="off" required></label>` : ''}
        ${requireCheck ? html`<label class="check"><input type="checkbox" name="ok"> <span>${requireCheck}</span></label>` : ''}
        <div class="dialog__actions">
          ${cancel ? html`<button type="button" class="btn btn--ghost" value="cancel" data-cancel>${cancel}</button>` : ''}
          <button type="submit" class="btn ${danger ? 'btn--danger' : 'btn--primary'}" value="ok" data-ok>${confirm}</button>
        </div>
      </form>`);
    document.body.append(d);
    const okBtn = d.querySelector('[data-ok]');
    const check = d.querySelector('input[name=ok]');
    const field = d.querySelector('input[name=value]');
    if (check) {
      okBtn.disabled = true;
      check.addEventListener('change', () => { okBtn.disabled = !check.checked; });
    }
    let result = false;
    d.querySelector('[data-cancel]')?.addEventListener('click', () => d.close());
    d.querySelector('form').addEventListener('submit', (e) => {
      if (field && !field.value.trim()) { e.preventDefault(); field.focus(); return; }
      result = field ? field.value : true;
    });
    d.addEventListener('close', () => { d.remove(); resolve(result); });
    d.showModal();
    (field || (cancel ? d.querySelector('[data-cancel]') : okBtn)).focus();
  });
}

// ---------- Área de transferência ----------

export async function copyText(text, what = 'Texto', fem = false) {
  const done = fem ? 'copiada' : 'copiado';
  try {
    if (!navigator.clipboard || !window.isSecureContext) throw new Error('sem clipboard');
    await navigator.clipboard.writeText(text);
    toast(`${what} ${done}! Agora é só colar.`);
    announce(`${what} ${done}.`);
    return true;
  } catch {
    // Alternativa: mostra o texto selecionado para copiar à mão.
    const d = document.createElement('dialog');
    d.className = 'dialog';
    d.innerHTML = toHtml(html`
      <form method="dialog" class="dialog__form">
        <h2 class="dialog__title">Copie ${fem ? 'a' : 'o'} ${what.toLowerCase()}</h2>
        <p class="dialog__body">Não consegui copiar sozinho. Toque e segure no texto abaixo e escolha <strong>Copiar</strong>.</p>
        <textarea class="input input--area" readonly rows="6">${text}</textarea>
        <div class="dialog__actions"><button class="btn btn--primary" value="ok">Pronto</button></div>
      </form>`);
    document.body.append(d);
    d.addEventListener('close', () => d.remove());
    d.showModal();
    const ta = d.querySelector('textarea');
    ta.focus();
    ta.select();
    return false;
  }
}

// ---------- Datas e dinheiro ----------

const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho',
  'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

export function formatLongDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso));
  if (!m) return '';
  return `${+m[3]} de ${MONTHS[+m[2] - 1]} de ${m[1]}`;
}
export function formatShortDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}
export function formatStamp(ts) {
  const d = ts?.toDate ? ts.toDate() : null;
  if (!d) return '';
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
export const money = (n) => `R$ ${Number(n || 0).toLocaleString('pt-BR')}`;
export const priceRange = (g) => `${money(g.min)} a ${money(g.max)}`;

export function countdownText(days) {
  if (days === null || days === undefined) return '';
  if (days > 1) return `Faltam ${days} dias`;
  if (days === 1) return 'É amanhã!';
  if (days === 0) return 'É hoje! 🎉';
  return 'A troca já aconteceu';
}

export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// ---------- Ilustrações (SVG inline, leves) ----------

export const svgGift = raw(`
<svg class="gift" viewBox="0 0 200 200" aria-hidden="true" focusable="false">
  <ellipse cx="100" cy="184" rx="62" ry="8" fill="rgba(0,0,0,.12)"/>
  <g class="gift__box">
    <rect x="40" y="92" width="120" height="88" rx="8" fill="#b8232d"/>
    <rect x="40" y="92" width="120" height="14" fill="#9e1b24"/>
    <rect x="91" y="92" width="18" height="88" fill="#e7c66f"/>
  </g>
  <g class="gift__lid">
    <rect x="32" y="72" width="136" height="26" rx="7" fill="#d1343e"/>
    <rect x="91" y="72" width="18" height="26" fill="#f0d68a"/>
    <path d="M100 72c-14-26-46-30-46-12 0 12 22 14 46 12z" fill="#e7c66f" stroke="#b8902f" stroke-width="2"/>
    <path d="M100 72c14-26 46-30 46-12 0 12-22 14-46 12z" fill="#e7c66f" stroke="#b8902f" stroke-width="2"/>
    <circle cx="100" cy="71" r="7" fill="#f0d68a" stroke="#b8902f" stroke-width="2"/>
  </g>
</svg>`);

export const svgTree = raw(`
<svg class="tree" viewBox="0 0 120 150" aria-hidden="true" focusable="false">
  <path d="M60 6l6 12 13 2-9.5 9 2.3 13L60 36l-11.8 6 2.3-13-9.5-9 13-2z" fill="#e7c66f"/>
  <path d="M60 30 28 74h14L20 106h18L8 136h104L82 106h18L78 74h14z" fill="#1d6b52"/>
  <path d="M60 30 28 74h14L20 106h18L8 136h52z" fill="#155240"/>
  <rect x="52" y="136" width="16" height="12" rx="2" fill="#7a4a2b"/>
  <circle cx="46" cy="66" r="4" fill="#d1343e"/><circle cx="74" cy="88" r="4.5" fill="#e7c66f"/>
  <circle cx="40" cy="100" r="4.5" fill="#e7c66f"/><circle cx="82" cy="118" r="5" fill="#d1343e"/>
  <circle cx="58" cy="122" r="4.5" fill="#fbf4e6"/><circle cx="64" cy="58" r="3.5" fill="#fbf4e6"/>
</svg>`);

export const svgSprig = raw(`
<svg class="sprig" viewBox="0 0 240 40" aria-hidden="true" focusable="false">
  <path d="M20 22 C70 10 170 10 220 22" stroke="#d9b25f" stroke-width="1.5" fill="none" stroke-linecap="round"/>
  <g fill="#2c8a69">
    <path d="M96 20c-8-10-22-12-30-6 8 8 20 9 30 6z"/><path d="M144 20c8-10 22-12 30-6-8 8-20 9-30 6z"/>
    <path d="M104 18c-2-12-12-20-22-20 2 12 10 18 22 20z"/><path d="M136 18c2-12 12-20 22-20-2 12-10 18-22 20z"/>
  </g>
  <circle cx="114" cy="20" r="6" fill="#d1343e"/><circle cx="126" cy="20" r="6" fill="#b8232d"/>
  <circle cx="120" cy="12" r="6" fill="#d1343e"/><circle cx="118" cy="10" r="1.8" fill="#fff" opacity=".6"/>
</svg>`);

// ---------- Confete (canvas, curto e discreto) ----------

export function confetti() {
  if (reducedMotion()) return;
  const c = document.createElement('canvas');
  c.className = 'confetti';
  c.setAttribute('aria-hidden', 'true');
  document.body.append(c);
  const ctx = c.getContext('2d');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const W = (c.width = innerWidth * dpr);
  const H = (c.height = innerHeight * dpr);
  const colors = ['#d1343e', '#e7c66f', '#2c8a69', '#fbf4e6', '#b8232d'];
  const parts = Array.from({ length: 110 }, () => ({
    x: W / 2 + (Math.random() - 0.5) * W * 0.3,
    y: H * 0.38,
    vx: (Math.random() - 0.5) * 14 * dpr,
    vy: (-Math.random() * 13 - 5) * dpr,
    s: (Math.random() * 6 + 5) * dpr,
    r: Math.random() * Math.PI,
    vr: (Math.random() - 0.5) * 0.3,
    c: colors[(Math.random() * colors.length) | 0],
  }));
  const start = performance.now();
  (function frame(t) {
    const k = (t - start) / 2600;
    ctx.clearRect(0, 0, W, H);
    for (const p of parts) {
      p.vy += 0.38 * dpr; p.vx *= 0.985; p.x += p.vx; p.y += p.vy; p.r += p.vr;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - k);
      ctx.translate(p.x, p.y); ctx.rotate(p.r);
      ctx.fillStyle = p.c;
      ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
      ctx.restore();
    }
    if (k < 1) requestAnimationFrame(frame); else c.remove();
  })(start);
}

// ---------- Neve de fundo ----------

export function startSnow() {
  const c = document.getElementById('snow');
  if (!c) return;
  const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  let raf = 0;
  let flakes = [];
  const ctx = c.getContext('2d');
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    c.width = innerWidth * dpr; c.height = innerHeight * dpr;
    const n = Math.round(Math.min(70, (innerWidth * innerHeight) / 22000));
    flakes = Array.from({ length: n }, () => ({
      x: Math.random() * c.width, y: Math.random() * c.height,
      r: (Math.random() * 1.8 + 0.8) * dpr, v: (Math.random() * 0.35 + 0.2) * dpr,
      w: Math.random() * Math.PI * 2, a: Math.random() * 0.45 + 0.25,
    }));
  }
  function frame() {
    ctx.clearRect(0, 0, c.width, c.height);
    for (const f of flakes) {
      f.y += f.v; f.w += 0.01; f.x += Math.sin(f.w) * 0.3;
      if (f.y > c.height + 4) { f.y = -4; f.x = Math.random() * c.width; }
      ctx.globalAlpha = f.a;
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2); ctx.fill();
    }
    raf = requestAnimationFrame(frame);
  }
  function sync() {
    cancelAnimationFrame(raf);
    if (mq?.matches || document.hidden) { ctx.clearRect(0, 0, c.width, c.height); return; }
    raf = requestAnimationFrame(frame);
  }
  resize();
  addEventListener('resize', () => { resize(); sync(); });
  document.addEventListener('visibilitychange', sync);
  mq?.addEventListener?.('change', sync);
  sync();
}
