// Lógica pura do sorteio e dos códigos. Sem DOM e sem Firebase:
// roda igual no navegador e no Node (testes em test/draw.test.mjs).

// Alfabeto sem caracteres ambíguos: sem l, o, 0, 1 (e sem maiúsculas,
// para o link ser fácil de ditar se for preciso).
export const ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';
export const GROUP_ID_LENGTH = 16;
export const TOKEN_LENGTH = 20;
export const MIN_PEOPLE = 3;

function getCrypto() {
  const c = globalThis.crypto;
  if (!c || typeof c.getRandomValues !== 'function') {
    throw new Error('crypto.getRandomValues indisponível');
  }
  return c;
}

// Inteiro uniforme em [0, max) sem viés de módulo (amostragem por rejeição).
export function randomInt(max) {
  if (!Number.isInteger(max) || max <= 0 || max > 2 ** 32) {
    throw new RangeError('max inválido');
  }
  const limit = Math.floor(2 ** 32 / max) * max;
  const buf = new Uint32Array(1);
  const c = getCrypto();
  for (;;) {
    c.getRandomValues(buf);
    if (buf[0] < limit) return buf[0] % max;
  }
}

export function randomCode(length) {
  let out = '';
  for (let i = 0; i < length; i++) out += ALPHABET[randomInt(ALPHABET.length)];
  return out;
}

export const newGroupId = () => randomCode(GROUP_ID_LENGTH);
export const newToken = () => randomCode(TOKEN_LENGTH);

export function isValidCode(code, length) {
  if (typeof code !== 'string' || code.length !== length) return false;
  for (const ch of code) if (!ALPHABET.includes(ch)) return false;
  return true;
}

// Fisher-Yates com crypto. Não altera o array recebido.
export function shuffle(items) {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Recebe a lista de códigos e devolve um Map: quem dá -> quem recebe.
// Um único ciclo: cada um dá para o próximo e o último para o primeiro.
// Isso garante que ninguém tira a si mesmo, todos tiram e são tirados
// exatamente uma vez, não há pares trocados (A↔B) com 3 ou mais pessoas
// e nunca sobra "a última pessoa sem saída".
export function drawCycle(tokens) {
  if (!Array.isArray(tokens)) throw new TypeError('Lista de pessoas inválida.');
  if (tokens.length < MIN_PEOPLE) {
    throw new RangeError(`São necessárias pelo menos ${MIN_PEOPLE} pessoas.`);
  }
  if (new Set(tokens).size !== tokens.length) {
    throw new Error('Há códigos repetidos na lista.');
  }
  const order = shuffle(tokens);
  const pairs = new Map();
  order.forEach((giver, i) => pairs.set(giver, order[(i + 1) % order.length]));
  return pairs;
}

// ---------- Nomes ----------

// Limpa espaços e linhas vazias de uma lista colada (um nome por linha).
export function parseNames(text) {
  return String(text ?? '')
    .split(/\r?\n/)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .map((s) => s.slice(0, 60));
}

export const normalizeName = (s) =>
  String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

// Nomes que se repetem entre os novos e/ou contra os que já existem.
export function findDuplicateNames(newNames, existingNames = []) {
  const seen = new Map();
  for (const n of existingNames) seen.set(normalizeName(n), (seen.get(normalizeName(n)) || 0) + 1);
  const dups = new Set();
  for (const n of newNames) {
    const k = normalizeName(n);
    if (seen.has(k)) dups.add(n);
    seen.set(k, (seen.get(k) || 0) + 1);
  }
  return [...dups];
}

// ---------- Lista de desejos ----------

export const MAX_WISHES = 30;
export const MAX_WISH_TEXT = 140;

// Só aceita http(s). Devolve a URL normalizada ou '' se inválida.
export function safeUrl(raw) {
  let s = String(raw ?? '').trim();
  if (!s) return '';
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = 'https://' + s; // "loja.com/x" vira https://
  try {
    const u = new URL(s);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    if (!u.hostname.includes('.')) return '';
    return u.href.slice(0, 500);
  } catch {
    return '';
  }
}

export function cleanWishlist(items) {
  return (Array.isArray(items) ? items : [])
    .map((it) => ({
      text: String(it?.text ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_WISH_TEXT),
      link: safeUrl(it?.link),
    }))
    .filter((it) => it.text)
    .slice(0, MAX_WISHES);
}

// ---------- Datas ----------

// Dias inteiros de "hoje" até a data (YYYY-MM-DD), no fuso local.
export function daysUntil(isoDate, now = new Date()) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate));
  if (!m) return null;
  const target = new Date(+m[1], +m[2] - 1, +m[3]);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target - today) / 86400000);
}
