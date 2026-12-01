// Painel da organizadora (login com Google). Nunca mostra quem tirou quem.
import {
  drawCycle, newGroupId, newToken, parseNames, findDuplicateNames, normalizeName,
  daysUntil, MIN_PEOPLE,
} from './draw.js';
import {
  html, setHtml, $, announce, toast, dialog, copyText,
  formatLongDate, formatShortDate, formatStamp, priceRange, countdownText, plural,
  svgTree, svgSprig,
} from './ui.js';
import { personLink, messageKind, buildMessage, MESSAGE_LABEL, whatsappUrl } from './messages.js';

const MAX_PEOPLE = 150;
const BATCH_LIMIT = 450; // o Firestore aceita até 500 operações por lote

let sdk;
let app;
let user = null;
let unsubs = [];
let view = null; // estado da tela de grupo aberta

export async function start(appEl) {
  app = appEl;
  sdk = await import('./sdk.js');
  sdk.onAuthStateChanged(sdk.auth, (u) => { user = u; route(); });
  addEventListener('hashchange', route);
}

function stopListening() {
  unsubs.forEach((u) => { try { u(); } catch { /* ignora */ } });
  unsubs = [];
  view = null;
}

function route() {
  stopListening();
  if (!user) return renderLogin();
  const m = /^#\/g\/([a-z0-9]{16})$/.exec(location.hash);
  if (m) renderGroup(m[1]);
  else renderGroups();
}

function friendlyError(err) {
  const code = err?.code || '';
  if (code === 'permission-denied') {
    return 'Sem permissão. Confira se você entrou com o e-mail que está no arquivo firestore.rules.';
  }
  if (code === 'unavailable' || !navigator.onLine) return 'Parece que está sem internet. Tente de novo.';
  return 'Algo deu errado. Tente de novo daqui a pouco.';
}

// ---------- Login ----------

function renderLogin() {
  document.title = 'Amigo Secreto de Natal 🎁';
  setHtml(app, html`
    <section class="card card--center login" aria-labelledby="t-login">
      ${svgTree}
      <p class="eyebrow eyebrow--dark">Amigo Secreto de Natal</p>
      <h1 class="title" id="t-login">Área de quem organiza</h1>
      <p class="lead">Entre com a sua conta Google para criar o grupo, adicionar as pessoas e fazer o sorteio.</p>
      <button class="btn btn--primary btn--block btn--lg" data-act="login">
        <span class="g-logo" aria-hidden="true">G</span> Entrar com o Google
      </button>
      <p class="login__err" id="login-err" role="alert"></p>
      <div class="login__note">
        <p><strong>Recebeu um link no WhatsApp?</strong> Abra o <em>seu link pessoal</em>.
        Você não precisa entrar aqui.</p>
      </div>
    </section>`);
  $('[data-act=login]', app).addEventListener('click', login);
}

async function login() {
  const err = $('#login-err', app);
  err.textContent = '';
  const provider = new sdk.GoogleAuthProvider();
  provider.setCustomParameters?.({ prompt: 'select_account' });
  try {
    await sdk.signInWithPopup(sdk.auth, provider);
  } catch (e) {
    const code = e?.code || '';
    if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
      return sdk.signInWithRedirect(sdk.auth, provider);
    }
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') return;
    err.textContent = code === 'auth/unauthorized-domain'
      ? 'Este endereço ainda não está autorizado no Firebase. Veja o passo 1 do README (domínios autorizados).'
      : 'Não consegui entrar. Tente de novo.';
    console.error(e);
  }
}

function shell(content) {
  return html`
    <header class="topbar">
      <a class="topbar__brand" href="#/"><span aria-hidden="true">🎄</span> Amigo Secreto</a>
      <div class="topbar__user">
        <span class="topbar__email">${user.email || ''}</span>
        <button class="btn btn--small btn--on-dark" data-act="logout">Sair</button>
      </div>
    </header>
    ${content}`;
}

function bindShell() {
  $('[data-act=logout]', app).addEventListener('click', () => sdk.signOut(sdk.auth));
}

// ---------- Lista de grupos ----------

function renderGroups() {
  document.title = 'Meus grupos · Amigo Secreto';
  setHtml(app, shell(html`
    <header class="hero hero--admin">
      ${svgSprig}
      <h1 class="hero__title">Seus grupos</h1>
    </header>
    <section class="card" aria-labelledby="t-groups">
      <h2 class="card__title" id="t-groups">Grupos que você organiza</h2>
      <ul class="group-list" id="group-list"><li class="muted">Carregando…</li></ul>
    </section>
    <section class="card" aria-labelledby="t-new">
      <h2 class="card__title" id="t-new"><span aria-hidden="true">✨</span> Criar um grupo</h2>
      <form id="new-group" class="form" novalidate>
        <label class="field"><span class="field__label">Nome do grupo</span>
          <input class="input" name="name" value="Amigo Secreto de Natal 2026" maxlength="80" required></label>
        <label class="field"><span class="field__label">Data da troca de presentes</span>
          <input class="input" type="date" name="date" value="2026-12-25" required></label>
        <div class="field-row">
          <label class="field"><span class="field__label">Valor mínimo (R$)</span>
            <input class="input" type="number" inputmode="numeric" name="min" value="80" min="0" step="1" required></label>
          <label class="field"><span class="field__label">Valor máximo (R$)</span>
            <input class="input" type="number" inputmode="numeric" name="max" value="200" min="0" step="1" required></label>
        </div>
        <p class="form__err" role="alert" id="new-err"></p>
        <button class="btn btn--primary btn--block btn--lg">Criar grupo</button>
      </form>
    </section>`));
  bindShell();

  const q = sdk.query(sdk.collection(sdk.db, 'groups'), sdk.where('ownerUid', '==', user.uid));
  unsubs.push(sdk.onSnapshot(q, (snap) => {
    const groups = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => String(b.date).localeCompare(String(a.date)));
    const list = $('#group-list', app);
    if (!list) return;
    setHtml(list, groups.length ? html`${groups.map((g) => html`
      <li><a class="group-link" href="#/g/${g.id}">
        <span class="group-link__name">${g.name}</span>
        <span class="group-link__meta">${formatShortDate(g.date)} · ${g.status === 'drawn' ? 'Sorteio feito' : 'Aguardando sorteio'}</span>
      </a></li>`)}` : html`<li class="muted">Você ainda não tem grupos. Crie o primeiro aqui embaixo.</li>`);
  }, (e) => { console.error(e); toast(friendlyError(e), 'error'); }));

  $('#new-group', app).addEventListener('submit', createGroup);
}

function readGroupForm(form) {
  const f = new FormData(form);
  const data = {
    name: String(f.get('name') || '').replace(/\s+/g, ' ').trim().slice(0, 80),
    date: String(f.get('date') || ''),
    min: Math.round(Number(f.get('min'))),
    max: Math.round(Number(f.get('max'))),
  };
  if (!data.name) return { error: 'Dê um nome ao grupo.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data.date)) return { error: 'Escolha a data da troca.' };
  if (!Number.isFinite(data.min) || !Number.isFinite(data.max) || data.min < 0 || data.max < 0) {
    return { error: 'Preencha os valores mínimo e máximo.' };
  }
  if (data.min > data.max) return { error: 'O valor mínimo não pode ser maior que o máximo.' };
  return { data };
}

async function createGroup(e) {
  e.preventDefault();
  const form = e.currentTarget;
  const err = $('#new-err', app);
  const { data, error } = readGroupForm(form);
  err.textContent = error || '';
  if (error) return;
  const btn = form.querySelector('button');
  btn.disabled = true;
  try {
    const gid = newGroupId();
    await sdk.setDoc(sdk.doc(sdk.db, 'groups', gid), {
      ...data, status: 'open', ownerUid: user.uid, createdAt: sdk.serverTimestamp(),
    });
    toast('Grupo criado! 🎄');
    location.hash = `#/g/${gid}`;
  } catch (ex) {
    console.error(ex);
    err.textContent = ex?.code === 'permission-denied'
      ? 'Esta conta Google não pode criar grupos. Confira o e-mail no arquivo firestore.rules (passo 3 do README).'
      : friendlyError(ex);
    btn.disabled = false;
  }
}

// ---------- Tela de um grupo ----------

function renderGroup(gid) {
  view = { gid, group: null, members: new Map(), wishes: new Map(), onlyMissing: false, formFilled: false, loaded: { g: false, m: false, w: false } };
  setHtml(app, shell(html`
    <nav class="crumbs"><a class="btn btn--small btn--on-dark" href="#/">← Meus grupos</a></nav>
    <header class="hero hero--admin" id="g-head"><p class="muted-on-dark">Carregando…</p></header>
    <section class="stats" id="g-stats" aria-label="Resumo"></section>
    <section class="card" id="g-draw" aria-live="polite"></section>
    <section class="card" id="g-add" aria-labelledby="t-add">
      <h2 class="card__title" id="t-add"><span aria-hidden="true">👪</span> Adicionar pessoas</h2>
      <p class="muted">Cole ou digite os nomes, <strong>um por linha</strong>. Se tiver nomes iguais, diferencie (ex.: “Ana S.” e “Ana P.”).</p>
      <label class="field"><span class="field__label">Nomes</span>
        <textarea class="input input--area" id="add-names" rows="5" placeholder="Vovó Maria&#10;Tio João&#10;Ana S."></textarea></label>
      <p class="form__err" id="add-err" role="alert"></p>
      <button class="btn btn--primary btn--block" data-act="add-people">Adicionar à lista</button>
    </section>
    <section class="card" aria-labelledby="t-people">
      <div class="people-head">
        <h2 class="card__title" id="t-people"><span aria-hidden="true">🎁</span> Pessoas</h2>
        <label class="toggle"><input type="checkbox" id="only-missing"> <span>Mostrar só quem falta</span></label>
      </div>
      <p class="muted" id="missing-explain"></p>
      <ul class="people" id="g-people"></ul>
    </section>
    <details class="card details" id="g-edit">
      <summary class="details__summary">Editar nome, data e valores</summary>
      <form id="edit-group" class="form" novalidate>
        <label class="field"><span class="field__label">Nome do grupo</span>
          <input class="input" name="name" maxlength="80" required></label>
        <label class="field"><span class="field__label">Data da troca de presentes</span>
          <input class="input" type="date" name="date" required></label>
        <div class="field-row">
          <label class="field"><span class="field__label">Valor mínimo (R$)</span>
            <input class="input" type="number" inputmode="numeric" name="min" min="0" step="1" required></label>
          <label class="field"><span class="field__label">Valor máximo (R$)</span>
            <input class="input" type="number" inputmode="numeric" name="max" min="0" step="1" required></label>
        </div>
        <p class="form__err" role="alert" id="edit-err"></p>
        <button class="btn btn--primary btn--block">Salvar mudanças</button>
      </form>
    </details>
    <section class="card card--danger" aria-labelledby="t-del">
      <h2 class="card__title" id="t-del">Excluir o grupo</h2>
      <p class="muted">Apaga o grupo, as pessoas, as listas e os resultados. Não dá para voltar atrás.</p>
      <button class="btn btn--danger-ghost btn--block" data-act="delete-group">Excluir este grupo</button>
    </section>`));
  bindShell();

  const { db, doc, collection, onSnapshot } = sdk;
  const fail = (e) => { console.error(e); toast(friendlyError(e), 'error'); };
  unsubs.push(onSnapshot(doc(db, 'groups', gid), (snap) => {
    if (!view) return;
    if (!snap.exists()) {
      stopListening();
      setHtml(app, shell(html`<section class="card card--center"><h1 class="title">Grupo não encontrado</h1>
        <p class="lead">Ele pode ter sido excluído.</p><a class="btn btn--primary btn--block" href="#/">Ver meus grupos</a></section>`));
      bindShell();
      return;
    }
    if (snap.data().ownerUid !== user.uid) {
      // Grupo de outra pessoa: não mostra nada dele.
      stopListening();
      setHtml(app, shell(html`<section class="card card--center"><h1 class="title">Grupo não encontrado</h1>
        <p class="lead">Este grupo não é da sua conta.</p><a class="btn btn--primary btn--block" href="#/">Ver meus grupos</a></section>`));
      bindShell();
      return;
    }
    view.group = snap.data();
    view.loaded.g = true;
    fillEditForm();
    renderDynamic();
  }, fail));
  unsubs.push(onSnapshot(collection(db, 'groups', gid, 'members'), (snap) => {
    if (!view) return;
    view.members = new Map(snap.docs.map((d) => [d.id, d.data()]));
    view.loaded.m = true;
    renderDynamic();
  }, fail));
  unsubs.push(onSnapshot(collection(db, 'groups', gid, 'wishlists'), (snap) => {
    if (!view) return;
    view.wishes = new Map(snap.docs.map((d) => [d.id, d.data()]));
    view.loaded.w = true;
    renderDynamic();
  }, fail));

  $('[data-act=add-people]', app).addEventListener('click', addPeople);
  $('#only-missing', app).addEventListener('change', (e) => { view.onlyMissing = e.target.checked; renderPeople(); });
  $('#g-people', app).addEventListener('click', onPersonAction);
  $('#g-draw', app).addEventListener('click', onDrawAction);
  $('#edit-group', app).addEventListener('submit', saveGroupEdit);
  $('[data-act=delete-group]', app).addEventListener('click', deleteGroup);
}

function fillEditForm() {
  const form = $('#edit-group', app);
  if (!form || view.formFilled) return;
  for (const k of ['name', 'date', 'min', 'max']) form.elements[k].value = view.group[k] ?? '';
  view.formFilled = true;
}

const wishCount = (m) => (view.wishes.get(m.wishId)?.items || []).length;
const isDrawn = () => view.group?.status === 'drawn';
const isMissing = (m) => (isDrawn() ? !m.revealedAt : !m.firstOpenedAt);

function sortedPeople() {
  return [...view.members.entries()]
    .map(([token, m]) => ({ token, ...m }))
    .sort((a, b) => (isMissing(b) - isMissing(a)) || a.name.localeCompare(b.name, 'pt-BR'));
}

// Só as partes que mudam são redesenhadas: formulários ficam intactos.
function renderDynamic() {
  if (!view?.loaded.g) return;
  const g = view.group;
  document.title = `${g.name} · Painel`;
  const days = daysUntil(g.date);
  setHtml($('#g-head', app), html`
    ${svgSprig}
    <p class="eyebrow">${g.status === 'drawn' ? 'Sorteio feito' : 'Aguardando sorteio'}</p>
    <h1 class="hero__title">${g.name}</h1>
    <ul class="facts">
      <li class="fact"><span aria-hidden="true">📅</span> <strong>${formatLongDate(g.date)}</strong></li>
      <li class="fact"><span aria-hidden="true">💝</span> <strong>${priceRange(g)}</strong></li>
      ${days !== null ? html`<li class="fact fact--count"><span aria-hidden="true">⏳</span> <strong>${countdownText(days)}</strong></li>` : ''}
    </ul>`);

  const all = [...view.members.values()];
  const n = all.length;
  const opened = all.filter((m) => m.firstOpenedAt).length;
  const listed = all.filter((m) => wishCount(m) > 0).length;
  const revealed = all.filter((m) => m.revealedAt).length;
  setHtml($('#g-stats', app), html`
    <div class="stat"><span class="stat__num">${opened}<small>/${n}</small></span><span class="stat__label">abriram o link</span></div>
    <div class="stat"><span class="stat__num">${listed}<small>/${n}</small></span><span class="stat__label">fizeram a lista</span></div>
    <div class="stat ${isDrawn() ? '' : 'stat--off'}"><span class="stat__num">${isDrawn() ? html`${revealed}<small>/${n}</small>` : '—'}</span>
      <span class="stat__label">${isDrawn() ? 'descobriram quem tiraram' : 'descobriram (depois do sorteio)'}</span></div>`);

  renderDrawBox(n);
  $('#g-add', app).hidden = isDrawn();
  renderPeople();
}

function renderDrawBox(n) {
  const box = $('#g-draw', app);
  if (isDrawn()) {
    const when = formatStamp(view.group.drawnAt);
    setHtml(box, html`
      <h2 class="card__title"><span aria-hidden="true">✅</span> Sorteio feito${when ? ` em ${when.replace(' ', ' às ')}` : ''}</h2>
      <p>Agora mande para cada pessoa a mensagem <strong>“O sorteio saiu”</strong> (botão verde em cada nome).
      Você não vê quem tirou quem, e ninguém vê pelo painel.</p>
      <p class="muted">Para adicionar ou remover pessoas, é preciso desfazer o sorteio.</p>
      <button class="btn btn--danger-ghost btn--block" data-act="undo">Desfazer o sorteio</button>`);
    return;
  }
  if (n < MIN_PEOPLE) {
    setHtml(box, html`
      <h2 class="card__title"><span aria-hidden="true">🎲</span> Sorteio</h2>
      <p>Adicione pelo menos <strong>${MIN_PEOPLE} pessoas</strong> para fazer o sorteio. Agora: ${n}.</p>
      <button class="btn btn--primary btn--block btn--lg" disabled>Fazer o sorteio</button>`);
    return;
  }
  setHtml(box, html`
    <h2 class="card__title"><span aria-hidden="true">🎲</span> Sorteio</h2>
    <p>Já dá para sortear entre <strong>${plural(n, 'pessoa', 'pessoas')}</strong>. Antes, confira se não falta ninguém:
    depois do sorteio não dá para adicionar nem remover pessoas sem desfazer.</p>
    <button class="btn btn--primary btn--block btn--lg" data-act="draw">🎲 Fazer o sorteio</button>`);
}

function personChips(m) {
  const wc = wishCount(m);
  return html`
    <li class="chip ${m.firstOpenedAt ? 'chip--ok' : 'chip--no'}">${m.firstOpenedAt
      ? `✓ Abriu o link ${formatStamp(m.firstOpenedAt)}`.trim() : 'Ainda não abriu'}</li>
    <li class="chip ${wc ? 'chip--ok' : 'chip--plain'}">${wc ? `Lista: ${plural(wc, 'item', 'itens')}` : 'Sem lista'}</li>
    ${isDrawn() ? html`<li class="chip ${m.revealedAt ? 'chip--ok' : 'chip--no'}">${m.revealedAt ? '✓ Já descobriu' : 'Ainda não descobriu'}</li>` : ''}`;
}

function renderPeople() {
  const list = $('#g-people', app);
  if (!list || !view.loaded.g) return;
  $('#missing-explain', app).textContent = isDrawn()
    ? 'Quem falta = quem ainda não descobriu quem tirou. Aparece primeiro.'
    : 'Quem falta = quem ainda não abriu o link. Aparece primeiro.';
  let people = sortedPeople();
  if (!people.length) {
    setHtml(list, html`<li class="empty">Ninguém ainda. Adicione os nomes acima.</li>`);
    return;
  }
  if (view.onlyMissing) people = people.filter(isMissing);
  if (!people.length) {
    setHtml(list, html`<li class="empty">Ninguém falta! 🎉</li>`);
    return;
  }
  const g = { ...view.group };
  setHtml(list, html`${people.map((m) => {
    const missing = isMissing(m);
    const kind = messageKind(g, m, wishCount(m));
    const msg = buildMessage(kind, g, m, personLink(view.gid, m.token));
    return html`
      <li class="person ${missing ? 'person--missing' : ''}" data-token="${m.token}">
        <div class="person__head">
          <h3 class="person__name">${m.name}</h3>
          ${missing ? html`<span class="badge">Falta</span>` : html`<span class="badge badge--ok">Ok</span>`}
        </div>
        <ul class="chips">${personChips(m)}</ul>
        <div class="person__actions">
          <a class="btn btn--whats" href="${whatsappUrl(msg)}" target="_blank" rel="noopener noreferrer">
            <span aria-hidden="true">💬</span> Enviar no WhatsApp <span class="btn__sub">${MESSAGE_LABEL[kind]}</span></a>
          <button class="btn btn--ghost" data-act="copy-msg">Copiar mensagem</button>
          <button class="btn btn--ghost" data-act="copy-link">Copiar link</button>
          <button class="btn btn--quiet" data-act="rename">Renomear</button>
          ${isDrawn() ? '' : html`<button class="btn btn--quiet btn--quiet-danger" data-act="remove">Remover</button>`}
        </div>
      </li>`;
  })}`);
}

// ---------- Ações ----------

async function onPersonAction(e) {
  const btn = e.target.closest('button[data-act]');
  if (!btn) return;
  const token = btn.closest('.person').dataset.token;
  const m = view.members.get(token);
  if (!m) return;
  const link = personLink(view.gid, token);
  const act = btn.dataset.act;
  if (act === 'copy-link') return copyText(link, 'Link');
  if (act === 'copy-msg') {
    return copyText(buildMessage(messageKind(view.group, m, wishCount(m)), view.group, m, link), 'Mensagem', true);
  }
  if (act === 'rename') return renamePerson(token, m);
  if (act === 'remove') return removePerson(token, m);
}

async function renamePerson(token, m) {
  const value = await dialog({
    title: 'Renomear', body: html`<p>Novo nome para <strong>${m.name}</strong>:</p>`,
    input: { label: 'Nome', value: m.name, maxlength: 60 }, confirm: 'Salvar',
  });
  if (!value) return;
  const name = value.replace(/\s+/g, ' ').trim().slice(0, 60);
  if (!name || name === m.name) return;
  const others = [...view.members.entries()].filter(([t]) => t !== token).map(([, x]) => x.name);
  if (others.some((o) => normalizeName(o) === normalizeName(name))) {
    toast(`Já existe alguém chamado “${name}”. Diferencie, por exemplo com a inicial do sobrenome.`, 'error');
    return;
  }
  try {
    const b = sdk.writeBatch(sdk.db);
    b.update(sdk.doc(sdk.db, 'groups', view.gid, 'members', token), { name });
    if (m.wishId) b.update(sdk.doc(sdk.db, 'groups', view.gid, 'wishlists', m.wishId), { name });
    await b.commit();
    toast('Nome atualizado.');
  } catch (ex) { console.error(ex); toast(friendlyError(ex), 'error'); }
}

async function removePerson(token, m) {
  if (isDrawn()) return;
  const ok = await dialog({
    title: `Remover ${m.name}?`,
    body: html`<p>O link de ${m.name} vai parar de funcionar e a lista de desejos será apagada.</p>`,
    confirm: 'Remover', danger: true,
  });
  if (!ok) return;
  try {
    const b = sdk.writeBatch(sdk.db);
    b.delete(sdk.doc(sdk.db, 'groups', view.gid, 'members', token));
    if (m.wishId) b.delete(sdk.doc(sdk.db, 'groups', view.gid, 'wishlists', m.wishId));
    await b.commit();
    toast(`${m.name} foi removido(a).`);
  } catch (ex) { console.error(ex); toast(friendlyError(ex), 'error'); }
}

async function addPeople() {
  const ta = $('#add-names', app);
  const err = $('#add-err', app);
  const names = parseNames(ta.value);
  err.textContent = '';
  if (isDrawn()) { err.textContent = 'O sorteio já foi feito. Desfaça o sorteio para adicionar pessoas.'; return; }
  if (!names.length) { err.textContent = 'Escreva pelo menos um nome.'; ta.focus(); return; }
  const existing = [...view.members.values()].map((m) => m.name);
  if (existing.length + names.length > MAX_PEOPLE) {
    err.textContent = `O limite é de ${MAX_PEOPLE} pessoas por grupo.`; return;
  }
  const dups = findDuplicateNames(names, existing);
  if (dups.length) {
    err.textContent = `Nome repetido: ${dups.join(', ')}. Diferencie, por exemplo: “Ana S.” e “Ana P.”.`;
    ta.focus();
    return;
  }
  const btn = $('[data-act=add-people]', app);
  btn.disabled = true;
  try {
    const b = sdk.writeBatch(sdk.db);
    for (const name of names) {
      const token = newToken();
      const wishId = newToken();
      b.set(sdk.doc(sdk.db, 'groups', view.gid, 'members', token), { name, wishId, createdAt: sdk.serverTimestamp() });
      b.set(sdk.doc(sdk.db, 'groups', view.gid, 'wishlists', wishId), { name, items: [], createdAt: sdk.serverTimestamp() });
    }
    await b.commit();
    ta.value = '';
    toast(`${plural(names.length, 'pessoa adicionada', 'pessoas adicionadas')}! Agora envie os links.`);
    announce(`${plural(names.length, 'pessoa adicionada', 'pessoas adicionadas')}.`);
  } catch (ex) {
    console.error(ex);
    err.textContent = friendlyError(ex);
  } finally {
    btn.disabled = false;
  }
}

async function onDrawAction(e) {
  const btn = e.target.closest('button[data-act]');
  if (!btn) return;
  if (btn.dataset.act === 'draw') return doDraw(btn);
  if (btn.dataset.act === 'undo') return undoDraw(btn);
}

async function doDraw(btn) {
  const people = [...view.members.entries()];
  if (people.length < MIN_PEOPLE || isDrawn()) return;
  const ok = await dialog({
    title: 'Fazer o sorteio agora?',
    body: html`<p>Vou sortear entre <strong>${plural(people.length, 'pessoa', 'pessoas')}</strong>.</p>
      <p>Depois disso não dá para adicionar nem remover pessoas (só desfazendo o sorteio).</p>`,
    confirm: '🎲 Sortear',
  });
  if (!ok) return;
  btn.disabled = true;
  try {
    const byToken = new Map(people);
    const pairs = drawCycle(people.map(([t]) => t));
    const b = sdk.writeBatch(sdk.db);
    for (const [giver, giftee] of pairs) {
      const g = byToken.get(giftee);
      b.set(sdk.doc(sdk.db, 'groups', view.gid, 'draws', giver), { gifteeWishId: g.wishId, gifteeName: g.name });
    }
    b.update(sdk.doc(sdk.db, 'groups', view.gid), { status: 'drawn', drawnAt: sdk.serverTimestamp() });
    await b.commit();
    toast('Sorteio feito! 🎉 Agora mande a mensagem para cada pessoa.');
    announce('Sorteio feito.');
  } catch (ex) {
    console.error(ex);
    toast(friendlyError(ex), 'error');
    btn.disabled = false;
  }
}

async function undoDraw(btn) {
  const n = view.members.size;
  const revealed = [...view.members.values()].filter((m) => m.revealedAt).length;
  const ok = await dialog({
    title: 'Desfazer o sorteio?',
    body: html`<p><strong>Isto apaga todos os resultados.</strong></p>
      <p>${revealed ? html`<strong>${plural(revealed, 'pessoa já descobriu', 'pessoas já descobriram')}</strong> quem tirou e vai ter que descobrir de novo, com um resultado novo.` : 'Ninguém descobriu ainda.'}</p>
      <p>As listas de desejos continuam salvas.</p>`,
    requireCheck: 'Entendi: os resultados de todos serão apagados.',
    confirm: 'Desfazer o sorteio', danger: true,
  });
  if (!ok) return;
  btn.disabled = true;
  try {
    const { db, doc, writeBatch, deleteField } = sdk;
    const b = writeBatch(db);
    for (const [token, m] of view.members) {
      b.delete(doc(db, 'groups', view.gid, 'draws', token));
      if (m.revealedAt) b.update(doc(db, 'groups', view.gid, 'members', token), { revealedAt: deleteField() });
    }
    b.update(doc(db, 'groups', view.gid), { status: 'open', drawnAt: deleteField() });
    await b.commit();
    toast('Sorteio desfeito. Você pode sortear de novo.');
    announce(`Sorteio desfeito para ${plural(n, 'pessoa', 'pessoas')}.`);
  } catch (ex) {
    console.error(ex);
    toast(friendlyError(ex), 'error');
    btn.disabled = false;
  }
}

async function saveGroupEdit(e) {
  e.preventDefault();
  const form = e.currentTarget;
  const err = $('#edit-err', app);
  const { data, error } = readGroupForm(form);
  err.textContent = error || '';
  if (error) return;
  try {
    await sdk.updateDoc(sdk.doc(sdk.db, 'groups', view.gid), data);
    toast('Dados do grupo salvos.');
  } catch (ex) { console.error(ex); err.textContent = friendlyError(ex); }
}

async function deleteGroup() {
  const g = view.group;
  if (!g) return;
  const ok = await dialog({
    title: `Excluir “${g.name}”?`,
    body: html`<p>Apaga o grupo, as pessoas, as listas de desejos e os resultados do sorteio.
      Os links de todo mundo param de funcionar. <strong>Não dá para desfazer.</strong></p>`,
    requireCheck: 'Entendi: quero apagar tudo deste grupo.',
    confirm: 'Excluir o grupo', danger: true,
  });
  if (!ok) return;
  const { db, doc, writeBatch } = sdk;
  const gid = view.gid;
  const members = [...view.members.entries()];
  const ops = [];
  for (const [token] of members) ops.push(doc(db, 'groups', gid, 'draws', token));
  for (const [, m] of members) if (m.wishId) ops.push(doc(db, 'groups', gid, 'wishlists', m.wishId));
  for (const [token] of members) ops.push(doc(db, 'groups', gid, 'members', token));
  ops.push(doc(db, 'groups', gid));
  try {
    stopListening();
    if (ops.length > BATCH_LIMIT) {
      // Grupo muito grande para um lote só: reabre o grupo e apaga em partes.
      const first = writeBatch(db);
      first.update(doc(db, 'groups', gid), { status: 'open' });
      await first.commit();
      for (let i = 0; i < ops.length; i += BATCH_LIMIT) {
        const b = writeBatch(db);
        ops.slice(i, i + BATCH_LIMIT).forEach((r) => b.delete(r));
        await b.commit();
      }
    } else {
      const b = writeBatch(db);
      ops.forEach((r) => b.delete(r));
      await b.commit();
    }
    toast('Grupo excluído.');
    location.hash = '#/';
    route();
  } catch (ex) {
    console.error(ex);
    toast(friendlyError(ex), 'error');
    route();
  }
}

