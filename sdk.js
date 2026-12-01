// SDK completo (painel da organizadora): Auth + Firestore com tempo real.
import { firebaseConfig } from './firebase-config.js';
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import {
  getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, signOut, onAuthStateChanged,
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import {
  getFirestore, doc, collection, query, where, getDoc, setDoc, updateDoc,
  writeBatch, onSnapshot, serverTimestamp, deleteField,
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
export {
  GoogleAuthProvider, signInWithPopup, signInWithRedirect, signOut, onAuthStateChanged,
  doc, collection, query, where, getDoc, setDoc, updateDoc,
  writeBatch, onSnapshot, serverTimestamp, deleteField,
};
