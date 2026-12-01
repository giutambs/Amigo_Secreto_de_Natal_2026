// Testes da lógica pura do sorteio. Rodar com: npm run test:draw
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALPHABET, drawCycle, newGroupId, newToken, isValidCode, randomInt, shuffle,
  parseNames, findDuplicateNames, safeUrl, cleanWishlist, daysUntil,
  GROUP_ID_LENGTH, TOKEN_LENGTH, MAX_WISHES,
} from '../draw.js';

const people = (n) => Array.from({ length: n }, () => newToken());

function checkPairs(tokens, pairs) {
  assert.equal(pairs.size, tokens.length, 'todo mundo tira alguém');
  const received = new Set();
  for (const [giver, giftee] of pairs) {
    assert.ok(tokens.includes(giver));
    assert.ok(tokens.includes(giftee));
    assert.notEqual(giver, giftee, 'ninguém tira a si mesmo');
    assert.ok(!received.has(giftee), 'ninguém é tirado duas vezes');
    received.add(giftee);
    assert.notEqual(pairs.get(giftee), giver, 'sem troca de par (A↔B)');
  }
  assert.equal(received.size, tokens.length, 'todo mundo é tirado');
  // Ciclo único: seguindo a corrente a partir de qualquer pessoa, passa por todas.
  let cur = tokens[0];
  const seen = new Set();
  do { seen.add(cur); cur = pairs.get(cur); } while (cur !== tokens[0] && seen.size <= tokens.length);
  assert.equal(seen.size, tokens.length, 'ciclo único');
}

test('sorteio válido em milhares de rodadas para vários tamanhos', () => {
  for (const n of [3, 4, 5, 6, 7, 10, 15, 25, 60]) {
    const tokens = people(n);
    const rounds = n <= 10 ? 3000 : 500;
    for (let r = 0; r < rounds; r++) checkPairs(tokens, drawCycle(tokens));
  }
});

test('recusa menos de 3 pessoas, códigos repetidos e entrada inválida', () => {
  assert.throws(() => drawCycle([]), RangeError);
  assert.throws(() => drawCycle(['a']), RangeError);
  assert.throws(() => drawCycle(['a', 'b']), RangeError);
  assert.throws(() => drawCycle(['a', 'b', 'a']), /repetidos/);
  assert.throws(() => drawCycle('abc'), TypeError);
});

test('não altera a lista original', () => {
  const tokens = people(5);
  const copy = tokens.slice();
  drawCycle(tokens);
  assert.deepEqual(tokens, copy);
});

test('distribuição aproximadamente uniforme de quem cada um tira', () => {
  const tokens = ['A', 'B', 'C', 'D', 'E'];
  const N = 40000;
  const counts = {};
  for (let i = 0; i < N; i++) {
    const g = drawCycle(tokens).get('A');
    counts[g] = (counts[g] || 0) + 1;
  }
  assert.equal(counts.A, undefined);
  // 4 opções possíveis para A, cada uma ~25%.
  for (const t of ['B', 'C', 'D', 'E']) {
    const p = counts[t] / N;
    assert.ok(Math.abs(p - 0.25) < 0.015, `${t}: ${p}`);
  }
});

test('todos os ciclos possíveis aparecem com frequência parecida (n=4 → 6 ciclos)', () => {
  const tokens = ['A', 'B', 'C', 'D'];
  const N = 36000;
  const counts = new Map();
  for (let i = 0; i < N; i++) {
    const p = drawCycle(tokens);
    const key = tokens.map((t) => p.get(t)).join('');
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  assert.equal(counts.size, 6); // (4-1)! ciclos
  for (const [, c] of counts) assert.ok(Math.abs(c / N - 1 / 6) < 0.015);
});

test('shuffle e randomInt sem viés grosseiro', () => {
  const N = 60000;
  const hist = new Array(7).fill(0);
  for (let i = 0; i < N; i++) hist[randomInt(7)]++;
  for (const h of hist) assert.ok(Math.abs(h / N - 1 / 7) < 0.01);
  const pos = new Array(4).fill(0);
  for (let i = 0; i < N; i++) pos[shuffle(['x', 'y', 'z', 'w']).indexOf('x')]++;
  for (const p of pos) assert.ok(Math.abs(p / N - 0.25) < 0.012);
  assert.throws(() => randomInt(0), RangeError);
});

test('códigos únicos, no tamanho e no alfabeto certos', () => {
  assert.ok(!/[lo01]/.test(ALPHABET));
  const seen = new Set();
  for (let i = 0; i < 20000; i++) {
    const t = newToken();
    assert.equal(t.length, TOKEN_LENGTH);
    assert.ok(isValidCode(t, TOKEN_LENGTH));
    assert.ok(!seen.has(t));
    seen.add(t);
  }
  const g = newGroupId();
  assert.equal(g.length, GROUP_ID_LENGTH);
  assert.ok(isValidCode(g, GROUP_ID_LENGTH));
  assert.ok(!isValidCode('abc', 3 + 1));
  assert.ok(!isValidCode('l'.repeat(20), 20));
  assert.ok(!isValidCode(null, 20));
});

test('lista de nomes colada e nomes repetidos', () => {
  assert.deepEqual(parseNames('  Ana  S.\n\n\r\nVovó   Maria \n  '), ['Ana S.', 'Vovó Maria']);
  assert.deepEqual(findDuplicateNames(['Ana', 'Bia', 'ana '], []), ['ana ']);
  assert.deepEqual(findDuplicateNames(['João'], ['joao']), ['João']);
  assert.deepEqual(findDuplicateNames(['Ana S.', 'Ana P.'], []), []);
});

test('links da lista de desejos: só http(s)', () => {
  assert.equal(safeUrl('javascript:alert(1)'), '');
  assert.equal(safeUrl('data:text/html,<b>x'), '');
  assert.equal(safeUrl('JaVaScRiPt:alert(1)'), '');
  assert.equal(safeUrl('ftp://x.com'), '');
  assert.equal(safeUrl('https://loja.com/item?a=1'), 'https://loja.com/item?a=1');
  assert.equal(safeUrl('loja.com.br/livro'), 'https://loja.com.br/livro');
  assert.equal(safeUrl('qualquer coisa'), '');
  assert.equal(safeUrl(''), '');
  const many = Array.from({ length: 40 }, (_, i) => ({ text: `Item ${i}`, link: 'javascript:x' }));
  const clean = cleanWishlist([{ text: '  ' }, ...many]);
  assert.equal(clean.length, MAX_WISHES);
  assert.equal(clean[0].link, '');
});

test('contagem de dias', () => {
  const now = new Date(2026, 11, 1, 23, 50);
  assert.equal(daysUntil('2026-12-25', now), 24);
  assert.equal(daysUntil('2026-12-01', now), 0);
  assert.equal(daysUntil('2026-11-30', now), -1);
  assert.equal(daysUntil('25/12/2026', now), null);
});
