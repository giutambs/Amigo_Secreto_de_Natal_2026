// Tela do participante: abre pelo link pessoal, sem login.
import {
  isValidCode, GROUP_ID_LENGTH, TOKEN_LENGTH, cleanWishlist, safeUrl, daysUntil,
  MAX_WISHES, MAX_WISH_TEXT,
} from './draw.js';
import {
  html, setHtml, $, announce, toast, reducedMotion, sleep, confetti,
  formatLongDate, priceRange, countdownText, plural, svgGift, svgSprig, svgTree,
} from './ui.js';

let sdk;          // carregado só depois de validar o link
let app;
let gid;
let token;
const state = {
  group: null, member: null, myWish: null, draw: null, gifteeWish: null,
  items: [], dirty: false, revealing: false,
};

// Avisa antes de fechar a página se a lista tiver mudanças não salvas.
window.addEventListener('beforeunload', (e) => {
  if (state.dirty) { e.preventDefault(); e.returnValue = ''; }
});

export async function start(appEl, params) {
  app = appEl;
  gid = (params.get('g') || '').trim();
  token = (params.get('t') || '').trim();
  if (!isValidCode(gid, GROUP_ID_LENGTH) || !isValidCode(token, TOKEN_LENGTH)) return showInvalid();
  await load();
}

function isOfflineError(err) {
  const code = err?.code || '';
  return !navigator.onLine || code === 'unavailable' || code === 'deadline-exceeded'
    || /network|fetch|failed to load|importing a module/i.test(String(err?.message || err));
}

async function load() {
  setHtml(app, html`<div class="loading" role="status"><span class="loading__dot" aria-hidden="true"></span><span>Abrindo o seu link…</span></div>`);
  try {
    sdk ||= await import('./sdk-lite.js');
    const { db, doc, getDoc } = sdk;
    const [gSnap, mSnap] = await Promise.all([
      getDoc(doc(db, 'groups', gid)),
      getDoc(doc(db, 'groups', gid, 'members', token)),
    ]);
    if (!gSnap.exists() || !mSnap.exists()) return showInvalid();
    state.group = gSnap.data();
    state.member = mSnap.data();

    const loads = [];
    if (state.member.wishId) {
      loads.push(getDoc(doc(db, 'groups', gid, 'wishlists', state.member.wishId))
        .then((s) => { state.myWish = s.exists() ? s.data() : null; }));
    }
    loads.push(fetchDraw());
    await Promise.all(loads);
    state.items = (state.myWish?.items || []).map((it) => ({ text: it.text || '', link: it.link || '' }));

    markOpened();
    render();
  } catch (err) {
    console.error(err);
    if (err?.code === 'permission-denied' || err?.code === 'not-found') return showInvalid();
    if (isOfflineError(err)) return showOffline();
    return showOffline(true);
  }
}

async function fetchDraw() {
  const { db, doc, getDoc } = sdk;
  state.draw = null;
  state.gifteeWish = null;
  if (state.group.status !== 'drawn') return;
  const s = await getDoc(doc(db, 'groups', gid, 'draws', token));
  state.draw = s.exists() ? s.data() : null;
  if (state.draw?.gifteeWishId) {
    const w = await getDoc(doc(db, 'groups', gid, 'wishlists', state.draw.gifteeWishId));
    state.gifteeWish = w.exists() ? w.data() : null;
  }
}

// Confere de novo se o sorteio saiu, sem apagar o que a pessoa digitou na lista.
async function checkAgain(e) {
  const btn = e.currentTarget;
  btn.disabled = true;
  btn.textContent = 'Conferindo…';
  try {
    const { db, doc, getDoc } = sdk;
    const [g, m] = await Promise.all([
      getDoc(doc(db, 'groups', gid)),
      getDoc(doc(db, 'groups', gid, 'members', token)),
    ]);
    if (!g.exists() || !m.exists()) return showInvalid();
    state.group = g.data();
    state.member = { ...m.data(), firstOpenedAt: m.data().firstOpenedAt || true };
    await fetchDraw();
    renderDrawArea(false);
    if (state.group.status !== 'drawn') {
      announce('O sorteio ainda não saiu. Tente mais tarde.');
      toast('Ainda não saiu. Tente mais tarde.', 'info');
    }
  } catch (err) {
    console.error(err);
    toast(isOfflineError(err) ? 'Parece que está sem internet.' : 'Não consegui conferir agora.', 'error');
    btn.disabled = false;
    btn.textContent = 'Ver se o sorteio já saiu';
  }
}

// Grava "abriu o link" uma única vez. Só roda quando o JavaScript roda de
// verdade (a prévia do WhatsApp não executa JS, então não conta).
function markOpened() {
  if (state.member.firstOpenedAt) return;
  const { db, doc, updateDoc, serverTimestamp } = sdk;
  updateDoc(doc(db, 'groups', gid, 'members', token), { firstOpenedAt: serverTimestamp() })
    .catch((e) => console.warn('Não registrou a abertura', e));
}

// ---------- Mensagens de erro amigáveis ----------

function showInvalid() {
  document.title = 'Link com problema · Amigo Secreto';
  setHtml(app, html`
    <section class="card card--center" aria-labelledby="t-inv">
      ${svgTree}
      <h1 class="title" id="t-inv">Este link não está certo</h1>
      <p class="lead">Peça o seu de novo para quem organizou.</p>
      <p class="muted">Dica: às vezes o link chega cortado. Ele precisa ser copiado inteiro.</p>
    </section>`);
  app.focus();
}

function showOffline(generic = false) {
  setHtml(app, html`
    <section class="card card--center" aria-labelledby="t-off">
      ${svgTree}
      <h1 class="title" id="t-off">${generic ? 'Não consegui abrir agora' : 'Parece que está sem internet'}</h1>
      <p class="lead">${generic ? 'Espere um pouquinho e tente de novo.' : 'Confira se o Wi-Fi ou os dados do celular estão ligados e tente de novo.'}</p>
      <button class="btn btn--primary btn--block" data-act="retry">Tentar de novo</button>
    </section>`);
  $('[data-act=retry]', app).addEventListener('click', load);
  app.focus();
}

// ---------- Tela principal ----------

function render() {
  const { group, member } = state;
  document.title = `${member.name} · ${group.name}`;
  const days = daysUntil(group.date);
  setHtml(app, html`
    <header class="hero">
      ${svgSprig}
      <p class="eyebrow">${group.name}</p>
      <h1 class="hero__title">Olá, <span class="hero__name">${member.name}</span>!</h1>
      <ul class="facts" aria-label="Informações da troca">
        <li class="fact"><span aria-hidden="true">📅</span> Troca em <strong>${formatLongDate(group.date)}</strong></li>
        <li class="fact"><span aria-hidden="true">💝</span> Presente de <strong>${priceRange(group)}</strong></li>
        ${days !== null ? html`<li class="fact fact--count"><span aria-hidden="true">⏳</span> <strong>${countdownText(days)}</strong></li>` : ''}
      </ul>
    </header>
    <section id="draw-area" aria-live="polite"></section>
    <section class="card" id="my-list" aria-labelledby="t-mylist">
      <h2 class="card__title" id="t-mylist"><span aria-hidden="true">📝</span> Minha lista de desejos</h2>
      <p class="muted">Escreva o que você gostaria de ganhar. Pode ser um objeto ou uma experiência, como um jantar ou um passeio. O link da loja é opcional.</p>
      <ol class="wish-edit" id="wish-edit"></ol>
      <button type="button" class="btn btn--ghost btn--block" data-act="add">＋ Adicionar um desejo</button>
      <p class="hint" id="wish-hint" hidden></p>
      <button type="button" class="btn btn--primary btn--block btn--lg" data-act="save">Salvar minha lista</button>
      <p class="save-status" id="save-status" role="status" aria-live="polite"></p>
    </section>
    <footer class="foot">
      <p>Guarde este link: ele é só seu e você pode abrir quantas vezes quiser.</p>
    </footer>`);

  renderDrawArea(false);
  renderWishEditor();

  $('[data-act=add]', app).addEventListener('click', addWish);
  $('[data-act=save]', app).addEventListener('click', saveWishlist);
  $('#wish-edit', app).addEventListener('input', onWishInput);
  $('#wish-edit', app).addEventListener('click', onWishClick);

}

function gifteeName() {
  return state.gifteeWish?.name || state.draw?.gifteeName || '';
}

function renderDrawArea(justRevealed) {
  const area = $('#draw-area', app);
  const { group, member, draw } = state;

  if (group.status !== 'drawn') {
    setHtml(area, html`
      <div class="card card--center card--notice">
        <div class="notice-icon" aria-hidden="true">⏳</div>
        <h2 class="card__title">O sorteio ainda não aconteceu</h2>
        <p class="lead">Quando sair, é só abrir <strong>este mesmo link</strong> de novo para descobrir quem você tirou.</p>
        <p class="muted">Enquanto isso, que tal montar a sua lista de desejos aqui embaixo?</p>
        <button type="button" class="btn btn--ghost btn--block" data-act="reload">Ver se o sorteio já saiu</button>
      </div>`);
    $('[data-act=reload]', area).addEventListener('click', checkAgain);
    return;
  }

  if (!draw) {
    setHtml(area, html`
      <div class="card card--center card--notice">
        <h2 class="card__title">Seu resultado ainda não está pronto</h2>
        <p class="lead">Fale com quem organizou o amigo secreto.</p>
      </div>`);
    return;
  }

  if (!member.revealedAt && !justRevealed) {
    setHtml(area, html`
      <div class="card card--center card--reveal">
        <div class="gift-stage" id="gift-stage">${svgGift}</div>
        <h2 class="card__title">O sorteio já saiu!</h2>
        <button type="button" class="btn btn--primary btn--block btn--xl" data-act="reveal">
          <span aria-hidden="true">🎁</span> Descobrir quem eu tirei
        </button>
        <p class="muted">Ninguém mais vai ver. Só você.</p>
      </div>`);
    $('[data-act=reveal]', area).addEventListener('click', reveal);
    return;
  }

  const name = gifteeName();
  const items = state.gifteeWish?.items || [];
  setHtml(area, html`
    <div class="card card--center card--result ${justRevealed ? 'is-new' : ''}">
      <p class="eyebrow eyebrow--dark">Você tirou</p>
      <h2 class="result-name" id="result-name" tabindex="-1">${name}</h2>
      <p class="secret"><span aria-hidden="true">🤫</span> É segredo! Não conte para ninguém.</p>
      <p class="muted">Presente de <strong>${priceRange(group)}</strong> · troca em <strong>${formatLongDate(group.date)}</strong></p>
    </div>
    <div class="card" aria-labelledby="t-their">
      <h2 class="card__title" id="t-their"><span aria-hidden="true">🎄</span> O que ${name} gostaria de ganhar</h2>
      ${items.length ? html`
        <ul class="wish-view">
          ${items.map((it) => {
            const link = safeUrl(it.link);
            return html`<li class="wish-view__item">
              <span class="wish-view__text">${it.text}</span>
              ${link ? html`<a class="btn btn--link" href="${link}" target="_blank" rel="noopener noreferrer">Ver na loja <span class="host">(${hostOf(link)})</span> <span aria-hidden="true">↗</span></a>` : ''}
            </li>`;
          })}
        </ul>` : html`
        <p class="lead">${name} ainda não fez a lista.</p>
        <p class="muted">Volte a abrir este link mais perto da troca. A lista pode aparecer até lá.</p>`}
    </div>`);
  if (justRevealed) $('#result-name', area).focus();
}

function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}

async function reveal(e) {
  if (state.revealing) return;
  state.revealing = true;
  const btn = e.currentTarget;
  btn.disabled = true;
  btn.textContent = 'Abrindo o presente…';
  announce('Abrindo o presente…');
  $('#gift-stage', app)?.classList.add('is-opening');
  await sleep(reducedMotion() ? 250 : 1500);

  const { db, doc, updateDoc, serverTimestamp } = sdk;
  if (!state.member.revealedAt) {
    updateDoc(doc(db, 'groups', gid, 'members', token), { revealedAt: serverTimestamp() })
      .catch((err) => console.warn('Não registrou a revelação', err));
  }
  state.member.revealedAt = { local: true };
  state.revealing = false;
  renderDrawArea(true);
  confetti();
  announce(`Você tirou ${gifteeName()}.`);
}

// ---------- Editor da lista de desejos ----------

function renderWishEditor(focusIndex = -1) {
  const list = $('#wish-edit', app);
  if (!state.items.length) {
    setHtml(list, html`<li class="wish-empty">Sua lista está vazia. Toque em <strong>Adicionar um desejo</strong>.</li>`);
  } else {
    setHtml(list, html`${state.items.map((it, i) => html`
      <li class="wish-row" data-i="${i}">
        <label class="field">
          <span class="field__label">Desejo ${i + 1}</span>
          <input class="input" data-k="text" value="${it.text}" maxlength="${MAX_WISH_TEXT}"
            placeholder="Ex.: livro de receitas, jantar fora" autocomplete="off" enterkeyhint="next">
        </label>
        <label class="field">
          <span class="field__label field__label--soft">Link da loja (opcional)</span>
          <input class="input" data-k="link" value="${it.link}" inputmode="url" autocomplete="off"
            autocapitalize="off" spellcheck="false" placeholder="https://…" enterkeyhint="done">
        </label>
        <button type="button" class="btn btn--quiet" data-act="del" aria-label="Apagar o desejo ${i + 1}${it.text ? `: ${it.text}` : ''}">
          <span aria-hidden="true">🗑</span> Apagar
        </button>
      </li>`)}`);
  }
  const full = state.items.length >= MAX_WISHES;
  const addBtn = $('[data-act=add]', app);
  addBtn.disabled = full;
  const hint = $('#wish-hint', app);
  hint.hidden = !full;
  hint.textContent = full ? `Você chegou ao máximo de ${MAX_WISHES} desejos.` : '';
  if (focusIndex >= 0) $(`.wish-row[data-i="${focusIndex}"] input[data-k=text]`, list)?.focus();
}

function setDirty(v) {
  state.dirty = v;
  const s = $('#save-status', app);
  if (v) { s.textContent = 'Você tem mudanças que ainda não foram salvas.'; s.dataset.kind = 'warn'; }
}

function onWishInput(e) {
  const row = e.target.closest('.wish-row');
  if (!row) return;
  state.items[+row.dataset.i][e.target.dataset.k] = e.target.value;
  setDirty(true);
}

function onWishClick(e) {
  const del = e.target.closest('[data-act=del]');
  if (!del) return;
  const i = +del.closest('.wish-row').dataset.i;
  const [gone] = state.items.splice(i, 1);
  setDirty(true);
  renderWishEditor();
  announce(`Desejo ${gone.text ? `“${gone.text}” ` : ''}apagado. Lembre de salvar.`);
  const next = $(`.wish-row[data-i="${Math.min(i, state.items.length - 1)}"] input`, app);
  (next || $('[data-act=add]', app)).focus();
}

function addWish() {
  if (state.items.length >= MAX_WISHES) return;
  state.items.push({ text: '', link: '' });
  renderWishEditor(state.items.length - 1);
}

async function saveWishlist(e) {
  const btn = e.currentTarget;
  const status = $('#save-status', app);
  // Links digitados que não são endereços de site: avisa em vez de sumir com eles.
  const bad = state.items.find((it) => it.text.trim() && it.link.trim() && !safeUrl(it.link));
  if (bad) {
    status.dataset.kind = 'error';
    status.textContent = `O link de “${bad.text.trim()}” não parece um endereço de site. Confira ou apague o link.`;
    return;
  }
  const items = cleanWishlist(state.items);
  if (!state.member.wishId) {
    status.dataset.kind = 'error';
    status.textContent = 'Não foi possível salvar. Fale com quem organizou.';
    return;
  }
  btn.disabled = true;
  btn.textContent = 'Salvando…';
  try {
    const { db, doc, updateDoc, serverTimestamp } = sdk;
    await updateDoc(doc(db, 'groups', gid, 'wishlists', state.member.wishId), {
      items, updatedAt: serverTimestamp(),
    });
    state.items = items.map((it) => ({ ...it }));
    state.dirty = false;
    renderWishEditor();
    status.dataset.kind = 'ok';
    status.textContent = items.length
      ? `✓ Lista salva! ${plural(items.length, 'desejo', 'desejos')}.`
      : '✓ Lista salva (vazia).';
    toast('Lista salva! 🎁');
  } catch (err) {
    console.error(err);
    status.dataset.kind = 'error';
    status.textContent = isOfflineError(err)
      ? 'Não salvou: parece que está sem internet. Tente de novo.'
      : 'Não salvou. Tente de novo daqui a pouco.';
  } finally {
    btn.disabled = false;
    btn.textContent = 'Salvar minha lista';
  }
}

