// Testes das regras do Firestore no emulador oficial.
// Rodar com: npm run test:rules   (precisa de Java; baixa o emulador na 1ª vez)
import test, { before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import {
  initializeTestEnvironment, assertSucceeds, assertFails,
} from '@firebase/rules-unit-testing';
import {
  doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs, query, where,
  writeBatch, serverTimestamp, deleteField,
} from 'firebase/firestore';

const ORGANIZER = 'SEU_EMAIL@gmail.com'; // o mesmo de firestore.rules
const GID = 'grupoteste234567';
const T1 = 'tokenum234567abcdefg';
const T2 = 'tokendois34567abcdef';
const T3 = 'tokentres4567abcdefg';
const W1 = 'wishum234567abcdefgh';
const W2 = 'wishdois34567abcdefg';
const W3 = 'wishtres4567abcdefgh';

let env;
const owner = () => env.authenticatedContext('owner-uid', { email: ORGANIZER, email_verified: true }).firestore();
const other = () => env.authenticatedContext('other-uid', { email: 'outra@example.com', email_verified: true }).firestore();
const anon = () => env.unauthenticatedContext().firestore();

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-amigo-secreto',
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') },
  });
});
after(async () => { await env?.cleanup(); });

async function seed(status = 'open') {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'groups', GID), { name: 'Natal', date: '2026-12-25', min: 80, max: 200, status, ownerUid: 'owner-uid' });
    for (const [t, w, n] of [[T1, W1, 'Ana'], [T2, W2, 'Bia'], [T3, W3, 'Caio']]) {
      await setDoc(doc(db, 'groups', GID, 'members', t), { name: n, wishId: w });
      await setDoc(doc(db, 'groups', GID, 'wishlists', w), { name: n, items: [] });
    }
    if (status === 'drawn') {
      await setDoc(doc(db, 'groups', GID, 'draws', T1), { gifteeWishId: W2, gifteeName: 'Bia' });
      await setDoc(doc(db, 'groups', GID, 'draws', T2), { gifteeWishId: W3, gifteeName: 'Caio' });
      await setDoc(doc(db, 'groups', GID, 'draws', T3), { gifteeWishId: W1, gifteeName: 'Ana' });
    }
  });
}
beforeEach(async () => { await env.clearFirestore(); });

test('estranho não lista nada', async () => {
  await seed('drawn');
  const db = anon();
  await assertFails(getDocs(collection(db, 'groups')));
  await assertFails(getDocs(collection(db, 'groups', GID, 'members')));
  await assertFails(getDocs(collection(db, 'groups', GID, 'wishlists')));
  await assertFails(getDocs(collection(db, 'groups', GID, 'draws')));
  await assertFails(getDocs(collection(other(), 'groups', GID, 'members')));
  await assertFails(getDocs(query(collection(other(), 'groups'), where('ownerUid', '==', 'owner-uid'))));
});

test('dona lista os próprios grupos e pessoas, mas nem ela lista os resultados', async () => {
  await seed('drawn');
  const db = owner();
  await assertSucceeds(getDocs(query(collection(db, 'groups'), where('ownerUid', '==', 'owner-uid'))));
  await assertSucceeds(getDocs(collection(db, 'groups', GID, 'members')));
  await assertSucceeds(getDocs(collection(db, 'groups', GID, 'wishlists')));
  await assertFails(getDocs(collection(db, 'groups', GID, 'draws')));
});

test('participante lê só o próprio resultado (get pelo código, sem listar)', async () => {
  await seed('drawn');
  const db = anon();
  await assertSucceeds(getDoc(doc(db, 'groups', GID, 'draws', T1)));
  await assertSucceeds(getDoc(doc(db, 'groups', GID, 'members', T1)));
  await assertSucceeds(getDoc(doc(db, 'groups', GID, 'wishlists', W2)));
  await assertFails(getDocs(query(collection(db, 'groups', GID, 'draws'), where('gifteeName', '==', 'Bia'))));
});

test('participante não altera name nem wishId', async () => {
  await seed();
  const db = anon();
  await assertFails(updateDoc(doc(db, 'groups', GID, 'members', T1), { name: 'Hacker' }));
  await assertFails(updateDoc(doc(db, 'groups', GID, 'members', T1), { wishId: W2 }));
  await assertFails(updateDoc(doc(db, 'groups', GID, 'wishlists', W1), { name: 'Hacker' }));
  await assertFails(deleteDoc(doc(db, 'groups', GID, 'members', T1)));
  await assertFails(setDoc(doc(db, 'groups', GID, 'members', 'novoxxxxxxxxxxxxxxxx'), { name: 'X' }));
});

test('participante registra "abriu" uma vez só, com a hora do servidor', async () => {
  await seed();
  const db = anon();
  await assertFails(updateDoc(doc(db, 'groups', GID, 'members', T1), { firstOpenedAt: new Date(2020, 0, 1) }));
  await assertSucceeds(updateDoc(doc(db, 'groups', GID, 'members', T1), { firstOpenedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(db, 'groups', GID, 'members', T1), { firstOpenedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(db, 'groups', GID, 'members', T1), { firstOpenedAt: deleteField() }));
});

test('"descobriu" só depois do sorteio e uma vez só', async () => {
  await seed('open');
  await assertFails(updateDoc(doc(anon(), 'groups', GID, 'members', T1), { revealedAt: serverTimestamp() }));
  await env.clearFirestore();
  await seed('drawn');
  const db = anon();
  await assertSucceeds(updateDoc(doc(db, 'groups', GID, 'members', T1), { revealedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(db, 'groups', GID, 'members', T1), { revealedAt: serverTimestamp() }));
});

test('lista de desejos: participante salva até 30 itens', async () => {
  await seed();
  const db = anon();
  const items = (n) => Array.from({ length: n }, (_, i) => ({ text: `Item ${i}`, link: '' }));
  await assertSucceeds(updateDoc(doc(db, 'groups', GID, 'wishlists', W1), { items: items(30), updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(db, 'groups', GID, 'wishlists', W1), { items: items(31), updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(db, 'groups', GID, 'wishlists', W1), { items: 'texto', updatedAt: serverTimestamp() }));
});

test('não-dona não cria grupo', async () => {
  const g = { name: 'X', date: '2026-12-25', min: 1, max: 2, status: 'open' };
  await assertFails(setDoc(doc(anon(), 'groups', 'g1xxxxxxxxxxxxxx'), { ...g, ownerUid: 'x' }));
  await assertFails(setDoc(doc(other(), 'groups', 'g2xxxxxxxxxxxxxx'), { ...g, ownerUid: 'other-uid' }));
  const unverified = env.authenticatedContext('owner-uid', { email: ORGANIZER, email_verified: false }).firestore();
  await assertFails(setDoc(doc(unverified, 'groups', 'g3xxxxxxxxxxxxxx'), { ...g, ownerUid: 'owner-uid' }));
  // Mesmo a organizadora não pode criar em nome de outra pessoa.
  await assertFails(setDoc(doc(owner(), 'groups', 'g4xxxxxxxxxxxxxx'), { ...g, ownerUid: 'other-uid' }));
  await assertSucceeds(setDoc(doc(owner(), 'groups', 'g5xxxxxxxxxxxxxx'), { ...g, ownerUid: 'owner-uid' }));
});

test('não-dona não altera nem apaga grupo alheio', async () => {
  await seed();
  await assertFails(updateDoc(doc(other(), 'groups', GID), { name: 'Roubado' }));
  await assertFails(updateDoc(doc(anon(), 'groups', GID), { status: 'drawn' }));
  await assertFails(deleteDoc(doc(other(), 'groups', GID)));
  await assertFails(setDoc(doc(other(), 'groups', GID, 'draws', T1), { gifteeWishId: W1 }));
});

test('dona não consegue atualizar um resultado (draw)', async () => {
  await seed('drawn');
  await assertFails(updateDoc(doc(owner(), 'groups', GID, 'draws', T1), { gifteeName: 'Outra' }));
  await assertFails(setDoc(doc(owner(), 'groups', GID, 'draws', T1), { gifteeWishId: W3, gifteeName: 'Caio' }));
});

test('dona sorteia e desfaz em lote único', async () => {
  await seed('open');
  const db = owner();
  const b = writeBatch(db);
  b.set(doc(db, 'groups', GID, 'draws', T1), { gifteeWishId: W2, gifteeName: 'Bia' });
  b.set(doc(db, 'groups', GID, 'draws', T2), { gifteeWishId: W3, gifteeName: 'Caio' });
  b.set(doc(db, 'groups', GID, 'draws', T3), { gifteeWishId: W1, gifteeName: 'Ana' });
  b.update(doc(db, 'groups', GID), { status: 'drawn', drawnAt: serverTimestamp() });
  await assertSucceeds(b.commit());
  await assertSucceeds(updateDoc(doc(anon(), 'groups', GID, 'members', T1), { revealedAt: serverTimestamp() }));
  const u = writeBatch(db);
  for (const t of [T1, T2, T3]) u.delete(doc(db, 'groups', GID, 'draws', t));
  u.update(doc(db, 'groups', GID, 'members', T1), { revealedAt: deleteField() });
  u.update(doc(db, 'groups', GID), { status: 'open', drawnAt: deleteField() });
  await assertSucceeds(u.commit());
});

test('depois do sorteio a dona não adiciona nem remove pessoas (mas pode apagar o grupo todo)', async () => {
  await seed('drawn');
  const db = owner();
  await assertFails(setDoc(doc(db, 'groups', GID, 'members', 'novoxxxxxxxxxxxxxxxx'), { name: 'Dani', wishId: 'w' }));
  await assertFails(deleteDoc(doc(db, 'groups', GID, 'members', T1)));
  await assertSucceeds(updateDoc(doc(db, 'groups', GID, 'members', T1), { name: 'Ana Paula' }));
  const b = writeBatch(db);
  for (const t of [T1, T2, T3]) { b.delete(doc(db, 'groups', GID, 'draws', t)); b.delete(doc(db, 'groups', GID, 'members', t)); }
  for (const w of [W1, W2, W3]) b.delete(doc(db, 'groups', GID, 'wishlists', w));
  b.delete(doc(db, 'groups', GID));
  await assertSucceeds(b.commit());
});
