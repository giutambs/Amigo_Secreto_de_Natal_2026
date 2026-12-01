// Ponto de entrada. Sem servidor e sem rotas especiais (funciona no GitHub Pages):
//   ?g=<grupo>&t=<codigo>  → tela do participante
//   qualquer outro endereço → painel da organizadora
import { startSnow } from './ui.js';

startSnow();

const params = new URLSearchParams(location.search);
const app = document.getElementById('app');

function fatal(err) {
  console.error(err);
  app.innerHTML = `
    <section class="card card--center">
      <h1 class="title">Não consegui abrir agora</h1>
      <p class="lead">Confira se a internet está ligada e tente de novo.</p>
      <button class="btn btn--primary btn--block" onclick="location.reload()">Tentar de novo</button>
    </section>`;
}

if (params.has('g') || params.has('t')) {
  document.body.dataset.view = 'participant';
  import('./participant.js').then((m) => m.start(app, params)).catch(fatal);
} else {
  document.body.dataset.view = 'admin';
  import('./admin.js').then((m) => m.start(app)).catch(fatal);
}
