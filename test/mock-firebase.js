// Firebase SIMULADO para os testes de ponta a ponta (Playwright).
// O teste intercepta as URLs do SDK em www.gstatic.com e serve este arquivo.
// Os dados ficam no localStorage, então várias abas da mesma origem
// enxergam o mesmo "banco" (com tempo real via evento 'storage').
// Também imita as regras principais de firestore.rules, para pegar erros
// do app (ex.: participante tentando listar uma coleção).

const LS = globalThis.localStorage;
const G = (globalThis.__mockFb ||= { listeners: new Set(), authCbs: new Set() });

class FirebaseError extends Error {
  constructor(code, message) { super(message || code); this.code = code; this.name = 'FirebaseError'; }
}

const load = () => JSON.parse(LS.getItem('mockdb') || '{}');
const save = (db) => LS.setItem('mockdb', JSON.stringify(db));
const logOp = (op, path) => {
  const log = JSON.parse(LS.getItem('mocklog') || '[]');
  log.push({ op, path, auth: !!currentUser() });
  LS.setItem('mocklog', JSON.stringify(log));
};
const offline = () => LS.getItem('mockOffline') === '1';
const delay = () => new Promise((r) => setTimeout(r, Number(LS.getItem('mockDelay') || 5)));

async function guard() {
  await delay();
  if (offline()) throw new FirebaseError('unavailable', 'offline (simulado)');
}

// ---------- Timestamps ----------
class Timestamp {
  constructor(ms) { this._ms = ms; }
  toMillis() { return this._ms; }
  toDate() { return new Date(this._ms); }
}
const SENT_TS = '__serverTimestamp';
const SENT_DEL = '__deleteField';
export const serverTimestamp = () => ({ __sentinel: SENT_TS });
export const deleteField = () => ({ __sentinel: SENT_DEL });

function revive(v) {
  if (Array.isArray(v)) return v.map(revive);
  if (v && typeof v === 'object') {
    if ('__ts' in v) return new Timestamp(v.__ts);
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, revive(x)]));
  }
  return v;
}
function resolveWrite(data, now) {
  const out = {};
  for (const [k, v] of Object.entries(data)) {
    if (v && v.__sentinel === SENT_TS) out[k] = { __ts: now };
    else out[k] = JSON.parse(JSON.stringify(v));
  }
  return out;
}

// ---------- App ----------
export function initializeApp(config) { return { options: config }; }

// ---------- Auth ----------
// Só conta como logada a página que carregou o Auth (o painel). A tela do
// participante, mesmo aberta no mesmo navegador do teste, fica sem login.
const storedUser = () => JSON.parse(LS.getItem('mockauth') || 'null');
const currentUser = () => (G.authLoaded ? storedUser() : null);
export function getAuth() { G.authLoaded = true; return { get currentUser() { return currentUser(); } }; }
export class GoogleAuthProvider { setCustomParameters() {} }
function emitAuth() { const u = currentUser(); G.authCbs.forEach((cb) => setTimeout(() => cb(u), 0)); }
export async function signInWithPopup() {
  await delay();
  const u = JSON.parse(LS.getItem('mockNextUser') || 'null')
    || { uid: 'owner-uid', email: 'organizadora@example.com', emailVerified: true, displayName: 'Organizadora' };
  LS.setItem('mockauth', JSON.stringify(u));
  emitAuth();
  return { user: u };
}
export const signInWithRedirect = signInWithPopup;
export async function signOut() { LS.removeItem('mockauth'); emitAuth(); }
export function onAuthStateChanged(_auth, cb) {
  G.authCbs.add(cb);
  setTimeout(() => cb(currentUser()), 0);
  return () => G.authCbs.delete(cb);
}

// ---------- Firestore: referências ----------
export function getFirestore() { return { type: 'firestore' }; }
export function doc(base, ...segs) {
  const parts = base.type === 'collection' ? [base.path, ...segs] : segs;
  const path = parts.join('/');
  return { type: 'document', path, id: path.split('/').pop() };
}
export function collection(_db, ...segs) { return { type: 'collection', path: segs.join('/') }; }
export function where(field, op, value) { return { field, op, value }; }
export function query(col, ...filters) { return { type: 'query', path: col.path, filters }; }

const isChild = (col, p) => p.startsWith(col + '/') && !p.slice(col.length + 1).includes('/');
const segs = (p) => p.split('/');

// ---------- "Regras" simuladas (espelham firestore.rules) ----------
const ORGANIZERS = () => JSON.parse(LS.getItem('mockOrganizers') || '["organizadora@example.com"]');
function ownerOf(db, gid) { return db[`groups/${gid}`]?.ownerUid; }
function deny(msg) { throw new FirebaseError('permission-denied', `Missing or insufficient permissions. (${msg})`); }

function checkList(db, q) {
  const u = currentUser();
  const s = segs(q.path);
  if (s.length === 1) { // groups
    const f = q.filters?.find((x) => x.field === 'ownerUid' && x.op === '==');
    if (!u || !f || f.value !== u.uid) deny('list groups');
    return;
  }
  const [, gid, sub] = s;
  if (sub === 'draws') deny('list draws');
  if (!u || ownerOf(db, gid) !== u.uid) deny(`list ${sub}`);
}

function checkWrite(db, op, path, before, after) {
  const u = currentUser();
  const s = segs(path);
  if (s.length === 2) { // group
    if (op === 'create') {
      if (!u || !u.emailVerified || !ORGANIZERS().includes(u.email) || after.ownerUid !== u.uid) deny('create group');
      return;
    }
    if (!u || before?.ownerUid !== u.uid) deny(`${op} group`);
    return;
  }
  const [, gid, sub] = s;
  const isOwner = u && ownerOf(db, gid) === u.uid;
  const status = db[`groups/${gid}`]?.status;
  if (sub === 'draws') { if (!isOwner || op === 'update') deny(`${op} draw`); return; }
  if (sub === 'members') {
    if (op === 'update' && !isOwner) {
      const changed = Object.keys({ ...before, ...after }).filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
      if (!changed.every((k) => ['firstOpenedAt', 'revealedAt'].includes(k))) deny('member fields');
      for (const k of changed) if (before[k] !== undefined) deny(`${k} set twice`);
      if (changed.includes('revealedAt') && status !== 'drawn') deny('reveal before draw');
      return;
    }
    if (!isOwner) deny(`${op} member`);
    if (op === 'create' && status !== 'open') deny('add member after draw');
    return;
  }
  if (sub === 'wishlists') {
    if (op === 'update' && !isOwner) {
      const changed = Object.keys({ ...before, ...after }).filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
      if (!changed.every((k) => ['items', 'updatedAt'].includes(k))) deny('wishlist fields');
      if (!Array.isArray(after.items) || after.items.length > 30) deny('wishlist size');
      return;
    }
    if (!isOwner) deny(`${op} wishlist`);
  }
}

// ---------- Leituras ----------
function docSnap(path, data) {
  return { id: path.split('/').pop(), ref: { path }, exists: () => data !== undefined, data: () => (data === undefined ? undefined : revive(data)) };
}
function querySnap(db, q) {
  const docs = Object.keys(db).filter((p) => isChild(q.path, p))
    .filter((p) => (q.filters || []).every((f) => f.op === '==' && db[p][f.field] === f.value))
    .sort().map((p) => docSnap(p, db[p]));
  return { docs, size: docs.length, empty: !docs.length, forEach: (fn) => docs.forEach(fn) };
}

export async function getDoc(ref) {
  await guard();
  logOp('get', ref.path);
  return docSnap(ref.path, load()[ref.path]);
}
export async function getDocs(q) {
  await guard();
  const db = load();
  checkList(db, q);
  logOp('list', q.path);
  return querySnap(db, q);
}

export function onSnapshot(target, next, error) {
  const entry = {
    fire() {
      try {
        const db = load();
        if (target.type === 'document') { logOp('get', target.path); next(docSnap(target.path, db[target.path])); }
        else { checkList(db, target); logOp('list', target.path); next(querySnap(db, target)); }
      } catch (e) { G.listeners.delete(entry); error?.(e); }
    },
  };
  G.listeners.add(entry);
  setTimeout(() => entry.fire(), 0);
  return () => G.listeners.delete(entry);
}
function notify() { setTimeout(() => G.listeners.forEach((l) => l.fire()), 0); }
globalThis.addEventListener?.('storage', (e) => { if (e.key === 'mockdb') notify(); });

// ---------- Escritas ----------
function applyOps(ops) {
  const db = load();
  const next = { ...db };
  const now = Date.now();
  for (const o of ops) {
    const before = next[o.path];
    if (o.kind === 'set') {
      const after = resolveWrite(o.data, now);
      checkWrite(db, before ? 'update' : 'create', o.path, before, after);
      next[o.path] = after;
    } else if (o.kind === 'update') {
      if (!before) throw new FirebaseError('not-found', `No document to update: ${o.path}`);
      const after = { ...before, ...resolveWrite(o.data, now) };
      for (const [k, v] of Object.entries(o.data)) if (v && v.__sentinel === SENT_DEL) delete after[k];
      checkWrite(db, 'update', o.path, before, after);
      next[o.path] = after;
    } else if (o.kind === 'delete') {
      if (before) checkWrite(db, 'delete', o.path, before, undefined);
      delete next[o.path];
    }
  }
  save(next);
  ops.forEach((o) => logOp(o.kind, o.path));
  notify();
}

export async function setDoc(ref, data) { await guard(); applyOps([{ kind: 'set', path: ref.path, data }]); }
export async function updateDoc(ref, data) { await guard(); applyOps([{ kind: 'update', path: ref.path, data }]); }
export async function deleteDoc(ref) { await guard(); applyOps([{ kind: 'delete', path: ref.path }]); }
export function writeBatch() {
  const ops = [];
  const b = {
    set(ref, data) { ops.push({ kind: 'set', path: ref.path, data }); return b; },
    update(ref, data) { ops.push({ kind: 'update', path: ref.path, data }); return b; },
    delete(ref) { ops.push({ kind: 'delete', path: ref.path }); return b; },
    async commit() {
      await guard();
      if (ops.length > 500) throw new FirebaseError('invalid-argument', 'batch > 500');
      applyOps(ops);
    },
  };
  return b;
}
