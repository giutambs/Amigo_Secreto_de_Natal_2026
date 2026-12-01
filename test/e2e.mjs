// Testes de ponta a ponta (Playwright + Firebase simulado). Rodar com: npm run test:e2e
// Cobre o fluxo inteiro, segurança básica de HTML, acessibilidade (axe),
// tamanho dos alvos de toque, rolagem horizontal e capturas de tela.
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { serve } from './serve.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const MOCK = fileURLToPath(new URL('./mock-firebase.js', import.meta.url));
const AXE = require.resolve('axe-core/axe.min.js');
const SHOTS = fileURLToPath(new URL('./screenshots/', import.meta.url));
await mkdir(SHOTS, { recursive: true });

const server = await serve(0);
const BASE = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch();

// ---------- infraestrutura ----------
const results = [];
const errors = [];
let allowErrors = null; // regex de erros esperados no passo atual
async function step(name, fn) {
  const t = Date.now();
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`  ✔ ${name} (${Date.now() - t} ms)`);
  } catch (e) {
    results.push({ name, ok: false, e });
    console.log(`  ✘ ${name}\n    ${String(e.stack || e).split('\n').slice(0, 6).join('\n    ')}`);
  }
}

async function newContext(opts = {}) {
  const ctx = await browser.newContext({ locale: 'pt-BR', viewport: { width: 375, height: 800 }, ...opts });
  await ctx.route('https://www.gstatic.com/firebasejs/**', (route) => route.fulfill({
    path: MOCK, contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' },
  }));
  // Nada de rede externa nos testes (ex.: imagens injetadas).
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => (route.request().url().startsWith('https://www.gstatic.com/firebasejs/') ? route.fallback() : route.abort()));
  return ctx;
}
function watch(page, label) {
  page.on('pageerror', (e) => errors.push(`[${label}] pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const text = m.text();
    if (allowErrors && allowErrors.test(text)) return;
    errors.push(`[${label}] console.error: ${text}`);
  });
  page.on('dialog', (d) => { errors.push(`[${label}] alert/confirm nativo inesperado: ${d.message()}`); d.dismiss(); });
  return page;
}
const db = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('mockdb') || '{}'));
const log = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('mocklog') || '[]'));

async function membersByName(page, gid) {
  const data = await db(page);
  const out = {};
  for (const [p, v] of Object.entries(data)) {
    const m = p.match(/^groups\/([^/]+)\/members\/([^/]+)$/);
    if (m && m[1] === gid) out[v.name] = { token: m[2], ...v };
  }
  return out;
}
async function drawsOf(page, gid) {
  const data = await db(page);
  const wishOwner = {};
  for (const [p, v] of Object.entries(data)) {
    const m = p.match(/^groups\/([^/]+)\/members\/([^/]+)$/);
    if (m && m[1] === gid) wishOwner[v.wishId] = v.name;
  }
  const names = {};
  for (const [p, v] of Object.entries(data)) {
    const m = p.match(/^groups\/([^/]+)\/members\/([^/]+)$/);
    if (m && m[1] === gid) names[m[2]] = v.name;
  }
  const pairs = {};
  for (const [p, v] of Object.entries(data)) {
    const m = p.match(/^groups\/([^/]+)\/draws\/([^/]+)$/);
    if (m && m[1] === gid) pairs[names[m[2]]] = wishOwner[v.gifteeWishId];
  }
  return pairs;
}
const linkFor = (gid, token) => `${BASE}?g=${gid}&t=${token}`;

async function checkLayout(page, label) {
  const r = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const horiz = document.documentElement.scrollWidth > vw + 1;
    const small = [];
    const sel = 'button, a.btn, a.group-link, .topbar__brand, input:not([type=checkbox]), textarea, summary, label.toggle, label.check';
    for (const el of document.querySelectorAll(sel)) {
      const st = getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden') continue;
      const b = el.getBoundingClientRect();
      if (b.width === 0 || b.bottom < 0) continue;
      if (el.closest('[hidden]')) continue;
      if (b.height < 55.5 || b.width < 55.5) small.push(`${el.tagName}.${el.className} "${(el.textContent || el.value || '').trim().slice(0, 30)}" ${Math.round(b.width)}x${Math.round(b.height)}`);
    }
    const overflow = [];
    for (const el of document.querySelectorAll('main *')) {
      const b = el.getBoundingClientRect();
      if (b.width && b.right > vw + 1 && !el.closest('dialog')) overflow.push(`${el.tagName}.${el.className}`);
    }
    const fontSize = parseFloat(getComputedStyle(document.body).fontSize);
    return { horiz, small, overflow: overflow.slice(0, 5), fontSize };
  });
  assert.ok(!r.horiz, `${label}: rolagem horizontal`);
  assert.deepEqual(r.overflow, [], `${label}: elementos saindo da tela`);
  assert.deepEqual(r.small, [], `${label}: alvos de toque < 56px`);
  assert.ok(r.fontSize >= 20, `${label}: fonte base ${r.fontSize}px`);
}

const axeFindings = [];
async function axe(page, label) {
  await page.addScriptTag({ path: AXE });
  const res = await page.evaluate(async () => {
    // eslint-disable-next-line no-undef
    const r = await axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] });
    return r.violations.map((v) => ({ id: v.id, impact: v.impact, n: v.nodes.length, help: v.help, target: v.nodes[0]?.target?.join(' ') }));
  });
  for (const v of res) axeFindings.push({ label, ...v });
  const bad = res.filter((v) => v.impact === 'critical' || v.impact === 'serious');
  assert.deepEqual(bad, [], `${label}: violações axe críticas/sérias`);
}
async function shot(page, name, full = true) {
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${SHOTS}${name}.jpg`, type: 'jpeg', quality: 80, fullPage: full, animations: 'disabled' });
}
async function shotDesktop(page, url, name, before) {
  const ctx = page.context();
  const p = await ctx.newPage();
  watch(p, `desk:${name}`);
  await p.setViewportSize({ width: 1280, height: 900 });
  await p.goto(url);
  if (before) await before(p);
  await p.waitForTimeout(300);
  await checkLayout(p, `${name} 1280`);
  await p.screenshot({ path: `${SHOTS}${name}-1280.jpg`, type: 'jpeg', quality: 80, fullPage: true, animations: 'disabled' });
  await p.close();
}

// ======================================================================
console.log('Teste de ponta a ponta\n');
const ctx = await newContext({ deviceScaleFactor: 2, permissions: ['clipboard-read', 'clipboard-write'] });
const admin = watch(await ctx.newPage(), 'admin');
let gid;
let people;
const EVIL = '<img src=x onerror="window.__xss=1">Zé';
const NAMES = ['Vovó Maria', 'Tio João', 'Ana S.', EVIL];

await step('login da organizadora', async () => {
  await admin.goto(BASE);
  await admin.getByRole('heading', { name: 'Área de quem organiza' }).waitFor();
  await checkLayout(admin, 'login 375');
  await axe(admin, 'login');
  await shot(admin, 'admin-login-375');
  await shotDesktop(admin, BASE, 'admin-login');
  await admin.getByRole('button', { name: /Entrar com o Google/ }).click();
  await admin.getByRole('heading', { name: 'Seus grupos' }).waitFor();
});

await step('criar grupo com os valores padrão', async () => {
  assert.equal(await admin.locator('input[name=name]').inputValue(), 'Amigo Secreto de Natal 2026');
  assert.equal(await admin.locator('input[name=date]').inputValue(), '2026-12-25');
  assert.equal(await admin.locator('input[name=min]').inputValue(), '80');
  assert.equal(await admin.locator('input[name=max]').inputValue(), '200');
  await admin.locator('input[name=min]').fill('300');
  await admin.getByRole('button', { name: 'Criar grupo' }).click();
  await admin.getByText('O valor mínimo não pode ser maior que o máximo.').waitFor();
  await admin.locator('input[name=min]').fill('80');
  await admin.getByRole('button', { name: 'Criar grupo' }).click();
  await admin.waitForURL(/#\/g\/[a-z2-9]{16}$/);
  gid = admin.url().split('/').pop();
  await admin.getByRole('heading', { level: 1, name: 'Amigo Secreto de Natal 2026' }).waitFor();
  await admin.getByText('25 de dezembro de 2026').first().waitFor();
});

await step('adicionar nomes (com aviso de nome repetido)', async () => {
  await admin.locator('#add-names').fill('Vovó Maria\nTio João\nAna S.\nana s.');
  await admin.getByRole('button', { name: 'Adicionar à lista' }).click();
  await admin.getByText(/Nome repetido: ana s\./).waitFor();
  assert.equal(await admin.locator('.person').count(), 0);
  // O texto digitado continua lá para corrigir.
  assert.match(await admin.locator('#add-names').inputValue(), /ana s\./);
  await admin.locator('#add-names').fill(NAMES.join('\n'));
  await admin.getByRole('button', { name: 'Adicionar à lista' }).click();
  await admin.locator('.person').nth(3).waitFor();
  assert.equal(await admin.locator('#add-names').inputValue(), '');
  people = await membersByName(admin, gid);
  assert.deepEqual(Object.keys(people).sort(), [...NAMES].sort());
  for (const p of Object.values(people)) assert.match(p.token, /^[a-km-np-z2-9]{20}$/);
  assert.equal(await admin.locator('.person--missing').count(), 4);
  assert.equal(await admin.evaluate(() => window.__xss), undefined, 'XSS executou no painel');
  assert.equal(await admin.locator('.person__name', { hasText: '<img src=x' }).count(), 1, 'nome malicioso aparece como texto');
});

await step('não destrói texto digitado quando chega atualização em tempo real', async () => {
  await admin.locator('#add-names').fill('Rascunho que não pode sumir');
  await admin.locator('#g-edit summary').click();
  await admin.locator('#edit-group input[name=name]').fill('Nome em edição');
  // Outra aba altera o banco (simula o participante abrindo o link).
  const other = watch(await ctx.newPage(), 'other');
  await other.goto(linkFor(gid, people['Tio João'].token));
  await other.getByText('Olá,').waitFor();
  await other.close();
  await admin.locator('.chip--ok', { hasText: 'Abriu o link' }).first().waitFor();
  assert.equal(await admin.locator('#add-names').inputValue(), 'Rascunho que não pode sumir');
  assert.equal(await admin.locator('#edit-group input[name=name]').inputValue(), 'Nome em edição');
  await admin.locator('#add-names').fill('');
  await admin.locator('#edit-group input[name=name]').fill('Amigo Secreto de Natal 2026');
  await admin.locator('#g-edit summary').click();
});

let vovo;
await step('participante abre o link antes do sorteio e monta a lista', async () => {
  vovo = watch(await ctx.newPage(), 'vovo');
  await vovo.goto(linkFor(gid, people['Vovó Maria'].token));
  await vovo.getByRole('heading', { name: 'Olá, Vovó Maria!' }).waitFor();
  await vovo.getByText('O sorteio ainda não aconteceu').waitFor();
  await vovo.getByText(/Faltam \d+ dias|É amanhã|É hoje|já aconteceu/).waitFor();
  await vovo.getByText('R$ 80 a R$ 200').first().waitFor();
  await shot(vovo, 'participante-antes-sorteio-vazio-375');
  await vovo.getByRole('button', { name: /Adicionar um desejo/ }).click();
  await vovo.locator('.wish-row input[data-k=text]').nth(0).fill('Livro de receitas da vovó');
  await vovo.locator('.wish-row input[data-k=link]').nth(0).fill('loja.com.br/livro');
  await vovo.getByRole('button', { name: /Adicionar um desejo/ }).click();
  await vovo.locator('.wish-row input[data-k=text]').nth(1).fill('Jantar em família');
  await vovo.locator('.wish-row input[data-k=link]').nth(1).fill('javascript:alert(1)');
  await vovo.getByRole('button', { name: /Adicionar um desejo/ }).click();
  await vovo.locator('.wish-row input[data-k=text]').nth(2).fill('Item para apagar');
  await vovo.getByRole('button', { name: /Apagar o desejo 3/ }).click();
  assert.equal(await vovo.locator('.wish-row').count(), 2);
  await vovo.getByRole('button', { name: 'Salvar minha lista' }).click();
  await vovo.getByText(/O link de “Jantar em família” não parece/).waitFor();
  await vovo.locator('.wish-row input[data-k=link]').nth(1).fill('');
  await vovo.getByRole('button', { name: 'Salvar minha lista' }).click();
  await vovo.getByText('✓ Lista salva! 2 desejos.').waitFor();
  await checkLayout(vovo, 'participante antes 375');
  await axe(vovo, 'participante antes do sorteio');
  await shot(vovo, 'participante-antes-sorteio-375');
  await vovo.reload();
  await vovo.locator('.wish-row').nth(1).waitFor();
  assert.equal(await vovo.locator('.wish-row input[data-k=text]').nth(0).inputValue(), 'Livro de receitas da vovó');
  assert.equal(await vovo.locator('.wish-row input[data-k=link]').nth(0).inputValue(), 'https://loja.com.br/livro');
  await shotDesktop(vovo, linkFor(gid, people['Vovó Maria'].token), 'participante-antes-sorteio');
});

await step('máximo de 30 desejos', async () => {
  const p = watch(await ctx.newPage(), 'ana');
  await p.goto(linkFor(gid, people['Ana S.'].token));
  await p.getByRole('heading', { name: 'Olá, Ana S.!' }).waitFor();
  for (let i = 0; i < 30; i++) await p.getByRole('button', { name: /Adicionar um desejo/ }).click();
  assert.ok(await p.getByRole('button', { name: /Adicionar um desejo/ }).isDisabled());
  await p.getByText('Você chegou ao máximo de 30 desejos.').waitFor();
  assert.equal(await p.locator('.wish-row').count(), 30);
  await p.close();
});

await step('painel mostra status e "quem falta" primeiro, com filtro', async () => {
  await admin.locator('.person', { hasText: 'Vovó Maria' }).locator('.chip', { hasText: 'Lista: 2 itens' }).waitFor();
  const vovoCard = admin.locator('.person', { hasText: 'Vovó Maria' });
  assert.match(await vovoCard.locator('.chip').first().textContent(), /Abriu o link \d\d\/\d\d \d\d:\d\d/);
  // Abriram: Tio João, Vovó e Ana. Lista: só a Vovó (a Ana não salvou).
  await admin.locator('.stat__num', { hasText: '3/4' }).waitFor();
  const stats = await admin.locator('.stat__num').allTextContents();
  assert.deepEqual(stats.slice(0, 2), ['3/4', '1/4']);
  // Quem falta (não abriu) aparece primeiro e com destaque.
  const first = admin.locator('.person').first();
  assert.equal(await first.locator('.person__name').textContent(), EVIL);
  assert.equal(await first.getAttribute('class'), 'person person--missing');
  assert.equal(await admin.locator('.person--missing').count(), 1);
  assert.equal(await first.locator('.chip').first().textContent(), 'Ainda não abriu');
  assert.equal(await vovoCard.locator('.chip').nth(1).textContent(), 'Lista: 2 itens');
  assert.equal(await admin.locator('.person', { hasText: 'Ana S.' }).locator('.chip').nth(1).textContent(), 'Sem lista');
  await admin.getByText('Mostrar só quem falta').click();
  assert.equal(await admin.locator('.person').count(), 1);
  await admin.getByText('Mostrar só quem falta').click();
  assert.equal(await admin.locator('.person').count(), 4);
  // Mensagem certa para cada momento.
  assert.match(await first.locator('.btn--whats').textContent(), /Convite/);
  assert.match(await admin.locator('.person', { hasText: 'Tio João' }).locator('.btn--whats').textContent(), /Lembrete da lista/);
  assert.match(await vovoCard.locator('.btn--whats').textContent(), /Convite/);
});

async function assertCardsOnlyOwnName() {
  const cards = await admin.locator('.person').all();
  for (const card of cards) {
    const own = await card.locator('.person__name').textContent();
    const text = await card.textContent();
    const href = decodeURIComponent((await card.locator('.btn--whats').getAttribute('href')).replace('https://wa.me/?text=', ''));
    for (const other of NAMES.filter((n) => n !== own)) {
      assert.ok(!text.includes(other), `Cartão de ${own} cita ${other}`);
      assert.ok(!href.includes(other), `Mensagem de ${own} cita ${other}`);
    }
  }
}

await step('WhatsApp, copiar mensagem e copiar link (com alternativa)', async () => {
  const card = admin.locator('.person', { hasText: 'Ana S.' });
  const href = await card.locator('.btn--whats').getAttribute('href');
  assert.ok(href.startsWith('https://wa.me/?text='), 'wa.me sem número');
  const msg = decodeURIComponent(href.slice('https://wa.me/?text='.length));
  assert.ok(msg.includes(linkFor(gid, people['Ana S.'].token)));
  assert.ok(msg.includes('Oi, Ana S.!') && msg.includes('lista de desejos'));
  assert.equal(await card.locator('.btn--whats').getAttribute('target'), '_blank');
  await card.getByRole('button', { name: 'Copiar link' }).click();
  await admin.getByText('Link copiado! Agora é só colar.').waitFor();
  assert.equal(await admin.evaluate(() => navigator.clipboard.readText()), linkFor(gid, people['Ana S.'].token));
  await card.getByRole('button', { name: 'Copiar mensagem' }).click();
  await admin.getByText('Mensagem copiada! Agora é só colar.').waitFor();
  assert.equal(await admin.evaluate(() => navigator.clipboard.readText()), msg);
  // Alternativa quando a área de transferência falha.
  await admin.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error('negado')); });
  await card.getByRole('button', { name: 'Copiar link' }).click();
  const dlg = admin.locator('dialog[open]');
  await dlg.getByText('Não consegui copiar sozinho').waitFor();
  assert.equal(await dlg.locator('textarea').inputValue(), linkFor(gid, people['Ana S.'].token));
  await dlg.getByRole('button', { name: 'Pronto' }).click();
  await assertCardsOnlyOwnName();
  await checkLayout(admin, 'painel antes 375');
  await axe(admin, 'painel antes do sorteio');
  await shot(admin, 'admin-grupo-antes-375');
});

await step('renomear pessoa (e recusar nome repetido)', async () => {
  const card = admin.locator('.person', { hasText: 'Tio João' });
  await card.getByRole('button', { name: 'Renomear' }).click();
  let dlg = admin.locator('dialog[open]');
  await dlg.locator('input[name=value]').fill('vovó maria');
  await dlg.getByRole('button', { name: 'Salvar' }).click();
  await admin.getByText(/Já existe alguém chamado/).waitFor();
  await card.getByRole('button', { name: 'Renomear' }).click();
  dlg = admin.locator('dialog[open]');
  await dlg.locator('input[name=value]').fill('Tio João B.');
  await dlg.getByRole('button', { name: 'Salvar' }).click();
  await admin.locator('.person__name', { hasText: 'Tio João B.' }).waitFor();
  NAMES[1] = 'Tio João B.';
  people = await membersByName(admin, gid);
});

await step('remover pessoa antes do sorteio e adicionar outra', async () => {
  await admin.locator('#add-names').fill('Primo Beto');
  await admin.getByRole('button', { name: 'Adicionar à lista' }).click();
  await admin.locator('.person__name', { hasText: 'Primo Beto' }).waitFor();
  const card = admin.locator('.person', { hasText: 'Primo Beto' });
  await card.getByRole('button', { name: 'Remover' }).click();
  await admin.locator('dialog[open]').getByRole('button', { name: 'Remover' }).click();
  await admin.locator('.person__name', { hasText: 'Primo Beto' }).waitFor({ state: 'detached' });
  assert.equal(await admin.locator('.person').count(), 4);
  const data = await db(admin);
  assert.equal(Object.values(data).filter((v) => v.name === 'Primo Beto').length, 0, 'apagou pessoa e lista');
});

await step('fazer o sorteio (com confirmação)', async () => {
  await admin.getByRole('button', { name: /Fazer o sorteio/ }).click();
  const dlg = admin.locator('dialog[open]');
  await dlg.getByText('Vou sortear entre 4 pessoas.').waitFor();
  await dlg.getByRole('button', { name: 'Cancelar' }).click();
  assert.equal((await db(admin))[`groups/${gid}`].status, 'open');
  await admin.getByRole('button', { name: /Fazer o sorteio/ }).click();
  await admin.locator('dialog[open]').getByRole('button', { name: /Sortear/ }).click();
  await admin.getByRole('heading', { name: /Sorteio feito/ }).waitFor();
  assert.ok(await admin.locator('#g-add').isHidden(), 'não dá para adicionar depois do sorteio');
  assert.equal(await admin.getByRole('button', { name: 'Remover' }).count(), 0);
  const pairs = await drawsOf(admin, gid);
  assert.equal(Object.keys(pairs).length, 4);
  assert.equal(new Set(Object.values(pairs)).size, 4);
  for (const [a, b] of Object.entries(pairs)) { assert.notEqual(a, b); assert.notEqual(pairs[b], a); }
  assert.match(await admin.locator('.person').first().locator('.btn--whats').textContent(), /O sorteio saiu/);
  await assertCardsOnlyOwnName();
  // O painel nunca leu os resultados.
  const readsByAdmin = (await log(admin)).filter((e) => e.auth && /\/draws\//.test(e.path) && (e.op === 'get' || e.op === 'list'));
  assert.deepEqual(readsByAdmin, []);
});

let gifteeOfVovo;
await step('participante descobre quem tirou e vê a lista do amigo', async () => {
  const pairs = await drawsOf(admin, gid);
  gifteeOfVovo = pairs['Vovó Maria'];
  await vovo.reload();
  await vovo.getByRole('button', { name: /Descobrir quem eu tirei/ }).waitFor();
  await checkLayout(vovo, 'revelar 375');
  await axe(vovo, 'botão revelar');
  await shot(vovo, 'participante-revelar-375');
  await shotDesktop(vovo, linkFor(gid, people['Vovó Maria'].token), 'participante-revelar');
  const t0 = Date.now();
  await vovo.getByRole('button', { name: /Descobrir quem eu tirei/ }).click();
  await vovo.locator('#result-name').waitFor();
  const dt = Date.now() - t0;
  assert.ok(dt >= 1400, `animação de suspense ~1,5 s (foi ${dt} ms)`);
  assert.equal(await vovo.locator('#result-name').textContent(), gifteeOfVovo);
  assert.ok(await vovo.locator('canvas.confetti').count() <= 1);
  await vovo.getByText('É segredo! Não conte para ninguém.').waitFor();
  await vovo.waitForTimeout(2800); // confete termina
  await checkLayout(vovo, 'resultado 375');
  await axe(vovo, 'resultado');
  await shot(vovo, 'participante-resultado-375');
  await admin.locator('.person', { hasText: 'Vovó Maria' }).locator('.chip', { hasText: 'Já descobriu' }).waitFor();
  assert.equal(await admin.evaluate(() => document.querySelectorAll('.stat__num')[2].textContent), '1/4');
});

await step('reabrir o link mostra o resultado direto, sem sortear de novo', async () => {
  const before = (await db(admin))[`groups/${gid}/members/${people['Vovó Maria'].token}`].revealedAt;
  await vovo.reload();
  await vovo.locator('#result-name').waitFor();
  assert.equal(await vovo.getByRole('button', { name: /Descobrir quem eu tirei/ }).count(), 0);
  assert.equal(await vovo.locator('#result-name').textContent(), gifteeOfVovo);
  const after = (await db(admin))[`groups/${gid}/members/${people['Vovó Maria'].token}`].revealedAt;
  assert.deepEqual(after, before, 'revealedAt não foi regravado');
  await shotDesktop(vovo, linkFor(gid, people['Vovó Maria'].token), 'participante-resultado');
});

await step('quem tirou a Vovó vê a lista dela, com link seguro', async () => {
  const pairs = await drawsOf(admin, gid);
  const santa = Object.keys(pairs).find((k) => pairs[k] === 'Vovó Maria');
  const p = watch(await ctx.newPage(), 'santa');
  await p.goto(linkFor(gid, people[santa].token));
  await p.getByRole('button', { name: /Descobrir quem eu tirei/ }).click();
  await p.locator('#result-name', { hasText: 'Vovó Maria' }).waitFor();
  await p.getByText('Livro de receitas da vovó').waitFor();
  await p.getByText('Jantar em família').waitFor();
  const a = p.locator('.wish-view a');
  assert.equal(await a.count(), 1);
  assert.equal(await a.getAttribute('href'), 'https://loja.com.br/livro');
  assert.equal(await a.getAttribute('target'), '_blank');
  assert.equal(await a.getAttribute('rel'), 'noopener noreferrer');
  assert.equal(await p.evaluate(() => window.__xss), undefined);
  await p.close();
});

await step('nome com HTML malicioso não executa', async () => {
  const p = watch(await ctx.newPage(), 'evil');
  await p.goto(linkFor(gid, people[EVIL].token));
  await p.locator('.hero__name').waitFor();
  assert.equal(await p.locator('.hero__name').textContent(), EVIL);
  assert.equal(await p.locator('main img').count(), 0);
  // Pode já ter revelado num passo anterior (se foi quem tirou a Vovó).
  const btn = p.getByRole('button', { name: /Descobrir quem eu tirei/ });
  await btn.or(p.locator('#result-name')).first().waitFor();
  if (await btn.count()) await btn.click();
  await p.locator('#result-name').waitFor();
  assert.equal(await p.evaluate(() => window.__xss), undefined);
  await p.close();
  assert.equal(await admin.evaluate(() => window.__xss), undefined);
  assert.equal(await vovo.evaluate(() => window.__xss), undefined);
});

await step('participante não consegue listar resultados nem mudar o próprio nome', async () => {
  const r = await vovo.evaluate(async ({ gid, token }) => {
    const fs = await import('https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore-lite.js');
    const out = {};
    try { await fs.getDocs(fs.query(fs.collection(fs.getFirestore(), 'groups', gid, 'draws'))); out.list = 'ok'; } catch (e) { out.list = e.code; }
    try { await fs.updateDoc(fs.doc(fs.getFirestore(), 'groups', gid, 'members', token), { name: 'Hacker' }); out.rename = 'ok'; } catch (e) { out.rename = e.code; }
    return out;
  }, { gid, token: people['Vovó Maria'].token });
  assert.deepEqual(r, { list: 'permission-denied', rename: 'permission-denied' });
});

await step('filtro "quem falta" depois do sorteio', async () => {
  await admin.getByText('Mostrar só quem falta').click();
  const names = await admin.locator('.person__name').allTextContents();
  const notRevealed = Object.values(await membersByName(admin, gid)).filter((m) => !m.revealedAt).map((m) => m.name).sort();
  assert.ok(notRevealed.length >= 1);
  assert.deepEqual([...names].sort(), notRevealed);
  await admin.getByText('Mostrar só quem falta').click();
  await checkLayout(admin, 'painel depois 375');
  await axe(admin, 'painel depois do sorteio');
  await shot(admin, 'admin-grupo-depois-375');
  await shotDesktop(admin, admin.url(), 'admin-grupo-depois', async (p) => { await p.locator('.person').first().waitFor(); });
});

await step('desfazer o sorteio (confirmação forte)', async () => {
  await admin.getByRole('button', { name: 'Desfazer o sorteio' }).click();
  const dlg = admin.locator('dialog[open]');
  await dlg.getByText(/pessoas já descobriram/).waitFor();
  const ok = dlg.getByRole('button', { name: 'Desfazer o sorteio' });
  assert.ok(await ok.isDisabled(), 'precisa marcar a confirmação');
  await dlg.getByText('Entendi: os resultados de todos serão apagados.').click();
  await ok.click();
  await admin.getByRole('button', { name: /Fazer o sorteio/ }).waitFor();
  const data = await db(admin);
  assert.equal(data[`groups/${gid}`].status, 'open');
  assert.equal(Object.keys(data).filter((k) => k.includes('/draws/')).length, 0);
  for (const p of Object.values(await membersByName(admin, gid))) assert.equal(p.revealedAt, undefined);
  await vovo.reload();
  await vovo.getByText('O sorteio ainda não aconteceu').waitFor();
  assert.equal(await vovo.locator('.wish-row').count(), 2, 'a lista continua salva');
});

await step('"Ver se o sorteio já saiu" atualiza sem apagar a lista em edição', async () => {
  await vovo.getByRole('button', { name: /Adicionar um desejo/ }).click();
  await vovo.locator('.wish-row input[data-k=text]').nth(2).fill('Ainda não salvei');
  await admin.getByRole('button', { name: /Fazer o sorteio/ }).click();
  await admin.locator('dialog[open]').getByRole('button', { name: /Sortear/ }).click();
  await admin.getByRole('heading', { name: /Sorteio feito/ }).waitFor();
  await vovo.getByRole('button', { name: 'Ver se o sorteio já saiu' }).click();
  await vovo.getByRole('button', { name: /Descobrir quem eu tirei/ }).waitFor();
  assert.equal(await vovo.locator('.wish-row input[data-k=text]').nth(2).inputValue(), 'Ainda não salvei');
  await vovo.getByRole('button', { name: 'Salvar minha lista' }).click();
  await vovo.getByText('✓ Lista salva! 3 desejos.').waitFor();
});

await step('links inválidos mostram mensagem amigável', async () => {
  const p = watch(await ctx.newPage(), 'invalid');
  for (const url of [`${BASE}?g=abc&t=def`, `${BASE}?g=${gid}&t=${'a'.repeat(20)}`, `${BASE}?g=${gid}`, `${BASE}?t=<script>`]) {
    await p.goto(url);
    await p.getByRole('heading', { name: 'Este link não está certo' }).waitFor();
    await p.getByText('Peça o seu de novo para quem organizou.').waitFor();
  }
  await checkLayout(p, 'link inválido 375');
  await axe(p, 'link inválido');
  await shot(p, 'participante-link-invalido-375');
  await p.close();
});

await step('sem internet: mensagem amigável e "Tentar de novo"', async () => {
  allowErrors = /offline \(simulado\)|unavailable/;
  const p = watch(await ctx.newPage(), 'offline');
  await p.goto(`${BASE}?g=${gid}&t=${people['Ana S.'].token}`);
  await p.getByRole('heading', { name: 'Olá, Ana S.!' }).waitFor();
  await p.evaluate(() => localStorage.setItem('mockOffline', '1'));
  await p.reload();
  await p.getByRole('heading', { name: 'Parece que está sem internet' }).waitFor();
  await shot(p, 'participante-sem-internet-375');
  await p.evaluate(() => localStorage.removeItem('mockOffline'));
  await p.getByRole('button', { name: 'Tentar de novo' }).click();
  await p.getByRole('heading', { name: 'Olá, Ana S.!' }).waitFor();
  await p.close();
  allowErrors = null;
});

await step('movimento reduzido: sem neve, sem confete, revela rápido', async () => {
  const c2 = await newContext({ reducedMotion: 'reduce' });
  const p = watch(await c2.newPage(), 'reduced');
  await p.goto(BASE);
  await p.evaluate((d) => localStorage.setItem('mockdb', d), JSON.stringify(await db(admin)));
  await p.goto(linkFor(gid, people['Ana S.'].token));
  assert.equal(await p.locator('#snow').evaluate((c) => getComputedStyle(c).display), 'none');
  const btn = p.getByRole('button', { name: /Descobrir quem eu tirei/ });
  const t0 = Date.now();
  await btn.click();
  await p.locator('#result-name').waitFor();
  assert.ok(Date.now() - t0 < 1200, 'revela rápido');
  assert.equal(await p.locator('canvas.confetti').count(), 0, 'sem confete');
  await c2.close();
});

await step('zoom de 200% (viewport de 640 px e 320 px) sem rolagem horizontal', async () => {
  for (const width of [640, 320]) {
    const p = watch(await ctx.newPage(), `zoom${width}`);
    await p.setViewportSize({ width, height: 800 });
    await p.goto(linkFor(gid, people['Vovó Maria'].token));
    await p.locator('.wish-row').first().waitFor();
    await checkLayout(p, `participante ${width}`);
    await p.goto(admin.url());
    await p.locator('.person').first().waitFor();
    await checkLayout(p, `painel ${width}`);
    await p.close();
  }
});

await step('conta Google não autorizada não cria grupo', async () => {
  allowErrors = /permission-denied|insufficient permissions/i;
  await admin.goto(BASE + '#/');
  await admin.getByRole('button', { name: 'Sair' }).click();
  await admin.getByRole('button', { name: /Entrar com o Google/ }).waitFor();
  await admin.evaluate(() => localStorage.setItem('mockNextUser', JSON.stringify({ uid: 'intrusa', email: 'intrusa@example.com', emailVerified: true })));
  await admin.getByRole('button', { name: /Entrar com o Google/ }).click();
  await admin.getByRole('heading', { name: 'Seus grupos' }).waitFor();
  await admin.getByText('Você ainda não tem grupos').waitFor(); // não vê o grupo da outra
  await admin.getByRole('button', { name: 'Criar grupo' }).click();
  await admin.getByText(/Esta conta Google não pode criar grupos/).waitFor();
  // Abrir o grupo de outra pessoa pelo endereço não mostra as pessoas.
  await admin.goto(`${BASE}#/g/${gid}`);
  await admin.getByRole('heading', { name: 'Grupo não encontrado' }).waitFor();
  assert.equal(await admin.locator('.person').count(), 0);
  assert.equal(await admin.getByText('Amigo Secreto de Natal 2026').count(), 0);
  await admin.getByRole('button', { name: 'Sair' }).click();
  await admin.evaluate(() => localStorage.removeItem('mockNextUser'));
  allowErrors = null;
});

await step('excluir o grupo apaga tudo e os links param de funcionar', async () => {
  await admin.goto(BASE + '#/');
  await admin.getByRole('button', { name: /Entrar com o Google/ }).click();
  await admin.getByRole('heading', { name: 'Seus grupos' }).waitFor();
  await admin.locator('.group-link').first().click();
  await admin.getByRole('button', { name: 'Excluir este grupo' }).click();
  const dlg = admin.locator('dialog[open]');
  await dlg.getByText('Entendi: quero apagar tudo deste grupo.').click();
  await dlg.getByRole('button', { name: 'Excluir o grupo' }).click();
  await admin.getByRole('heading', { name: 'Seus grupos' }).waitFor();
  await admin.getByText('Você ainda não tem grupos').waitFor();
  const left = Object.keys(await db(admin)).filter((k) => k.startsWith(`groups/${gid}`));
  assert.deepEqual(left, []);
  await vovo.reload();
  await vovo.getByRole('heading', { name: 'Este link não está certo' }).waitFor();
});

await step('nenhum erro de JavaScript em nenhuma página', async () => {
  assert.deepEqual(errors, []);
});

await browser.close();
server.close();

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passos ok`);
if (axeFindings.length) {
  console.log('\nAvisos do axe (moderados/menores, não bloqueiam):');
  const seen = new Set();
  for (const f of axeFindings) {
    const k = `${f.id}|${f.label}`;
    if (seen.has(k)) continue;
    seen.add(k);
    console.log(`  - [${f.impact}] ${f.label}: ${f.id} — ${f.help} (${f.target})`);
  }
}
process.exit(failed.length ? 1 : 0);
