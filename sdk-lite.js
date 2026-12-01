// SDK leve (tela do participante): Firestore Lite, sem login e sem tempo real.
// Bem menor que o SDK completo, para abrir rápido em celular com internet fraca.
import { firebaseConfig } from './firebase-config.js';
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import {
  getFirestore, doc, getDoc, updateDoc, serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore-lite.js';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
export { doc, getDoc, updateDoc, serverTimestamp };
