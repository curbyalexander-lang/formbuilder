import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, collection, writeBatch, serverTimestamp } from 'firebase/firestore';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const rules = readFileSync('./firestore.rules', 'utf8').replace(/function ownerEmail\(\) { return '[^']*'; }/, "function ownerEmail() { return 'owner@test.edu'; }");
const env = await initializeTestEnvironment({ projectId: 'demo-signup', firestore: { rules, host: '127.0.0.1', port: 8080 } });
const sha = s => createHash('sha256').update(s).digest('hex');
let pass = 0, fail = 0;
async function t(name, p) { try { await p; pass++; console.log('ok  ', name); } catch (e) { fail++; console.log('FAIL', name, e.message?.slice(0, 160)); } }

const owner = env.authenticatedContext('u-owner', { email: 'owner@test.edu', email_verified: true }).firestore();
const coadmin = env.authenticatedContext('u-co', { email: 'co@test.edu', email_verified: true }).firestore();
const rando = env.authenticatedContext('u-r', { email: 'rando@test.edu', email_verified: true }).firestore();
const anon = env.unauthenticatedContext().firestore();
const anon2 = env.unauthenticatedContext().firestore();

const F = 'forms/f1';
const form = { title: 'Office hours', open: true, showNames: true, slots: { a1: { label: 'Mon 10:00', date: '2027-01-11', cap: 1 }, b2: { label: 'Event', cap: 3 } }, questions: [] };

await t('owner creates form', assertSucceeds(setDoc(doc(owner, F), form)));
await t('random signed-in user cannot create form', assertFails(setDoc(doc(rando, 'forms/f2'), form)));
await t('co-admin cannot before being added', assertFails(setDoc(doc(coadmin, 'forms/f3'), form)));
await t('owner adds co-admin', assertSucceeds(setDoc(doc(owner, 'admins/co@test.edu'), { addedAt: 1 })));
await t('co-admin can now create form', assertSucceeds(setDoc(doc(coadmin, 'forms/f3'), { ...form, open: false })));
await t('anon can get a form', assertSucceeds(getDoc(doc(anon, F))));
await t('anon cannot list forms', assertFails(getDocs(collection(anon, 'forms'))));
await t('anon cannot edit form', assertFails(updateDoc(doc(anon, F), { title: 'x' })));

const T1 = 'a'.repeat(30), S1 = 'secret-one-xxxxxxxxxxxxxxxxxxxxx';
const b1 = writeBatch(anon);
b1.set(doc(anon, F + '/responses/' + T1), { answers: { name: 'Ann' }, seats: { a1_0: S1 }, at: serverTimestamp(), updatedAt: serverTimestamp() });
b1.set(doc(anon, F + '/seats/a1_0'), { h: sha(S1), at: serverTimestamp(), vacant: false, pub: { name: 'Ann' } });
await t('anon signs up (response + seat in one batch)', assertSucceeds(b1.commit()));

const S2 = 'secret-two-xxxxxxxxxxxxxxxxxxxxx';
await t('second person cannot take a full seat', assertFails(setDoc(doc(anon2, F + '/seats/a1_0'), { h: sha(S2), at: serverTimestamp(), vacant: false })));
await t('cannot exceed capacity with seat _1', assertFails(setDoc(doc(anon2, F + '/seats/a1_1'), { h: sha(S2), at: serverTimestamp(), vacant: false })));
await t('cannot claim unknown slot', assertFails(setDoc(doc(anon2, F + '/seats/zz_0'), { h: sha(S2), at: serverTimestamp(), vacant: false })));
await t('capacity 3 slot takes seat _2', assertSucceeds(setDoc(doc(anon2, F + '/seats/b2_2'), { h: sha(S2), at: serverTimestamp(), vacant: false })));
await t('capacity 3 slot refuses seat _3', assertFails(setDoc(doc(anon2, F + '/seats/b2_3'), { h: sha(S2), at: serverTimestamp(), vacant: false })));
await t('cannot fake a timestamp', assertFails(setDoc(doc(anon2, F + '/seats/b2_1'), { h: sha(S2), at: 5, vacant: false })));
await t('anyone can read seats (for the calendar)', assertSucceeds(getDocs(collection(anon2, F + '/seats'))));
await t('anon cannot list responses', assertFails(getDocs(collection(anon2, F + '/responses'))));
await t('edit-link holder can read own response', assertSucceeds(getDoc(doc(anon2, F + '/responses/' + T1))));
await t('short response id refused', assertFails(setDoc(doc(anon2, F + '/responses/short'), { answers: {}, seats: {}, at: serverTimestamp(), updatedAt: serverTimestamp() })));
await t('wrong proof cannot release seat', assertFails(setDoc(doc(anon2, F + '/seats/a1_0'), { vacant: true, proof: 'guess' })));
await t('wrong proof cannot take over seat', assertFails(setDoc(doc(anon2, F + '/seats/a1_0'), { h: sha(S2), at: serverTimestamp(), vacant: false, proof: 'guess' })));
const S1b = 'secret-one-b-xxxxxxxxxxxxxxxxxxx';
await t('holder edits seat with proof (rotates secret)', assertSucceeds(setDoc(doc(anon, F + '/seats/a1_0'), { h: sha(S1b), at: serverTimestamp(), vacant: false, pub: { name: 'Ann B' }, proof: S1 })));
await t('old secret no longer works', assertFails(setDoc(doc(anon2, F + '/seats/a1_0'), { vacant: true, proof: S1 })));
const b2 = writeBatch(anon);
b2.set(doc(anon, F + '/seats/a1_0'), { vacant: true, proof: S1b });
b2.delete(doc(anon, F + '/responses/' + T1));
await t('holder cancels (release + delete response)', assertSucceeds(b2.commit()));
await t('released seat can be claimed by someone else', assertSucceeds(setDoc(doc(anon2, F + '/seats/a1_0'), { h: sha(S2), at: serverTimestamp(), vacant: false })));
await t('owner can list responses', assertSucceeds(getDocs(collection(owner, F + '/responses'))));
await t('owner can remove a seat', assertSucceeds(deleteDoc(doc(owner, F + '/seats/b2_2'))));

await setDoc(doc(owner, 'forms/f4'), { ...form, showNames: false });
await t('names refused when form hides names', assertFails(setDoc(doc(anon, 'forms/f4/seats/a1_0'), { h: sha(S2), at: serverTimestamp(), vacant: false, pub: { name: 'Ann' } })));
await t('no-name seat ok on that form', assertSucceeds(setDoc(doc(anon, 'forms/f4/seats/a1_0'), { h: sha(S2), at: serverTimestamp(), vacant: false })));
await t('closed form refuses sign-ups', assertFails(setDoc(doc(anon, 'forms/f3/seats/a1_0'), { h: sha(S2), at: serverTimestamp(), vacant: false })));
await t('closed form refuses responses', assertFails(setDoc(doc(anon, 'forms/f3/responses/' + 'b'.repeat(30)), { answers: {}, seats: {}, at: serverTimestamp(), updatedAt: serverTimestamp() })));
await t('unverified email is not admin', assertFails(setDoc(doc(env.authenticatedContext('x', { email: 'owner@test.edu', email_verified: false }).firestore(), 'forms/f9'), form)));

console.log(`\n${pass} passed, ${fail} failed`);
await env.cleanup();
process.exit(fail ? 1 : 0);
