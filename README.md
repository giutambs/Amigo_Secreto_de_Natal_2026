# 🎄 Amigo Secreto de Natal

Site de sorteio de amigo secreto, feito para a família: **cada pessoa recebe só um nome e um link**. Sem cadastro, sem senha, sem e-mail e sem telefone. Só a organizadora entra, com a conta Google.

- Site estático (HTML, CSS e JavaScript puros, sem etapa de build) publicado no **GitHub Pages**.
- Dados no **Firebase Firestore**; login da organizadora com **Firebase Authentication (Google)**.
- Painel da organizadora na raiz do site; o participante abre `?g=<grupo>&t=<código>`.

| Participante (celular) | Resultado | Painel (computador) |
|---|---|---|
| ![Antes de revelar](test/screenshots/participante-revelar-375.jpg) | ![Resultado](test/screenshots/participante-resultado-375.jpg) | ![Painel](test/screenshots/admin-grupo-depois-1280.jpg) |

Mais capturas em [`test/screenshots/`](test/screenshots/).

---

## Passo a passo para colocar no ar

Você vai precisar de: uma conta Google, uma conta no GitHub e o programa `git` instalado. Os comandos abaixo são digitados no **Terminal** (Mac/Linux) ou no **Git Bash** (Windows).

### 1. Criar o projeto no Firebase

1. Acesse <https://console.firebase.google.com> e clique em **Adicionar projeto**. Dê um nome (ex.: `amigo-secreto-familia`). O Google Analytics pode ficar **desligado**.
2. No menu da esquerda: **Criação → Firestore Database → Criar banco de dados**.
   - Escolha **modo de produção**.
   - Local: **`southamerica-east1` (São Paulo)**. *Atenção: isso não pode ser mudado depois.*
3. No menu: **Criação → Authentication → Vamos começar**.
   - Aba **Método de login** → **Google** → **Ativar** → escolha seu e-mail de suporte → **Salvar**.
   - Aba **Configurações → Domínios autorizados → Adicionar domínio** → digite `SEU_USUARIO.github.io` (troque `SEU_USUARIO` pelo seu usuário do GitHub). Sem `https://` e sem barra no fim.

### 2. Registrar o app web e colar a configuração

1. No Firebase, clique na engrenagem ⚙️ → **Configurações do projeto** → em **Seus apps**, clique no ícone **`</>`** (Web).
2. Dê um apelido (ex.: `site`) e clique em **Registrar app**. **Não** precisa marcar "Firebase Hosting".
3. Aparece um bloco `const firebaseConfig = { ... }`. Copie os valores para o arquivo **`firebase-config.js`** deste projeto, substituindo os `COLE_AQUI` / `SEU-PROJETO`. Fica assim:

```js
export const firebaseConfig = {
  apiKey: 'AIza...',
  authDomain: 'amigo-secreto-familia.firebaseapp.com',
  projectId: 'amigo-secreto-familia',
  storageBucket: 'amigo-secreto-familia.appspot.com',
  messagingSenderId: '1234567890',
  appId: '1:1234567890:web:abc123',
};
```

> Esses valores **não são segredo** (qualquer site Firebase mostra os seus). Quem protege os dados são as regras do passo 3.

### 3. Colocar o seu e-mail nas regras e publicá-las

1. Abra **`firestore.rules`** e, logo no topo, troque `SEU_EMAIL@gmail.com` pelo e-mail Google com que você vai entrar no painel. Só esse e-mail consegue criar grupos.
2. Publique as regras. Há dois jeitos:

   **Jeito fácil (pelo site):** no Firebase, vá em **Firestore Database → Regras**, apague tudo, cole o conteúdo inteiro de `firestore.rules` e clique em **Publicar**.

   **Jeito pelo terminal** (precisa do [Node.js](https://nodejs.org) instalado):

```bash
npx firebase-tools login
```

```bash
npx firebase-tools deploy --only firestore:rules --project SEU-PROJETO
```

### 4. Publicar no GitHub Pages

1. No GitHub, crie um repositório novo (ex.: `amigo-secreto`). Pode ser **público** (os dados não ficam no repositório, ficam no Firebase). Não marque "Add a README".
2. No terminal, dentro da pasta do projeto:

```bash
git init
```

```bash
git add .
```

```bash
git commit -m "Amigo secreto de Natal"
```

```bash
git branch -M main
```

```bash
git remote add origin https://github.com/SEU_USUARIO/amigo-secreto.git
```

```bash
git push -u origin main
```

3. No GitHub, abra o repositório → **Settings → Pages**. Em **Build and deployment**: Source **Deploy from a branch**, Branch **`main`**, pasta **`/ (root)`** → **Save**.
4. Em 1 ou 2 minutos o site estará em `https://SEU_USUARIO.github.io/amigo-secreto/`.

> O arquivo `.nojekyll` já está no projeto para o GitHub Pages servir os arquivos como estão.

### 5. Teste real com 3 pessoas (faça antes de mandar para a família!)

1. Abra `https://SEU_USUARIO.github.io/amigo-secreto/` no computador e clique em **Entrar com o Google**.
2. Crie um grupo de teste (ex.: "Teste") e cole 3 nomes, um por linha: `Teste A`, `Teste B`, `Teste C`.
3. Toque em **Enviar no WhatsApp** do "Teste A" e mande para **você mesma**. Abra o link **no celular**. Confira:
   - aparece "Olá, Teste A!", a data e os valores;
   - monte uma lista com 2 itens (um com link de loja) e toque em **Salvar minha lista**.
4. No painel, veja "Teste A" mudar para **Abriu o link** e **Lista: 2 itens** (sozinho, sem recarregar).
5. Toque em **Fazer o sorteio**. Abra os 3 links (pode ser em abas anônimas) e toque em **Descobrir quem eu tirei** em cada um. Confira se ninguém tirou a si mesmo e se quem tirou o "Teste A" vê a lista dele.
6. Feche e reabra um link: o resultado tem que aparecer **direto**, igual.
7. Teste **Desfazer o sorteio** e depois **Excluir este grupo**.
8. Agora crie o grupo de verdade. 🎁

---

## Como funciona no dia a dia

1. **Criar o grupo:** nome, data da troca e valores (padrão: "Amigo Secreto de Natal 2026", 25/12/2026, R$ 80 a R$ 200).
2. **Adicionar pessoas:** cole os nomes, um por linha. Se houver nomes iguais, o site pede para diferenciar ("Ana S." e "Ana P.").
3. **Mandar os links:** em cada pessoa há **Enviar no WhatsApp** (abre o WhatsApp para você escolher o contato, com a mensagem pronta), **Copiar mensagem** e **Copiar link**. A mensagem muda sozinha conforme o momento:
   - **Convite** — para quem ainda não abriu o link;
   - **Lembrete da lista** — abriu, mas ainda não fez a lista (antes do sorteio);
   - **O sorteio saiu** — depois do sorteio.
4. **Acompanhar:** três contadores (abriram o link, fizeram a lista, descobriram quem tiraram). **Quem falta aparece primeiro**, com borda vermelha, e há o filtro **Mostrar só quem falta**. Antes do sorteio, "falta" = ainda não abriu; depois, "falta" = ainda não descobriu.
5. **Sortear:** com pelo menos 3 pessoas, toque em **Fazer o sorteio**. Depois disso não dá para adicionar nem remover pessoas (só desfazendo). Renomear continua possível.
6. O painel **nunca mostra quem tirou quem**.

---

## ⚠️ Cuidados e limites (leia!)

- **O link é a senha.** Quem tiver o link de uma pessoa consegue ver quem ela tirou e mexer na lista de desejos dela. Mande cada link só para a própria pessoa, e peça para ninguém encaminhar. O código tem 20 caracteres aleatórios, então ninguém "adivinha" um link.
- **Você, como dona do banco, tecnicamente consegue ver os resultados.** O painel não mostra os pares, mas no **console do Firebase** (Firestore Database → `groups` → `draws`) os resultados ficam gravados. Se quiser manter a surpresa para você também, simplesmente não abra essa parte do console.
- **Se alguém perder o link:** é só tocar em **Copiar link** ou **Enviar no WhatsApp** de novo no painel. O link é sempre o mesmo e o resultado não muda.
- **O que o "Desfazer o sorteio" apaga:** todos os resultados e a marcação "já descobriu". Quem já tinha descoberto vai ter que abrir o link de novo e vai tirar **outra pessoa** no novo sorteio. As **listas de desejos continuam salvas**, e "abriu o link" também.
- **Excluir o grupo** apaga tudo (pessoas, listas e resultados) e os links param de funcionar. Não tem volta.
- **"Abriu o link"** é marcado quando a página carrega de verdade no celular da pessoa. A prévia que o WhatsApp mostra na conversa normalmente não conta. Mas se outra pessoa abrir o link (por exemplo, um neto ajudando a avó), também conta como "abriu".
- **Limites práticos:** até 150 pessoas por grupo, 30 desejos por pessoa. O plano gratuito do Firebase sobra para uma família.
- **Sem internet:** a pessoa vê "Parece que está sem internet" e um botão **Tentar de novo**.

---

## Decisões e suposições

- **Lista de desejos em documento separado (`wishlists/{wishId}`).** O modelo sugerido guardava o `gifteeToken` (o código do amigo) dentro do resultado. Como **o código é a senha**, quem tirasse a Vovó descobriria o link da Vovó e poderia ver quem *ela* tirou (e marcar "abriu"/"descobriu" no lugar dela). Por isso cada pessoa tem também um `wishId` próprio: o resultado aponta só para a lista de desejos (`gifteeWishId`), nunca para o link. O pior que quem tirou a Vovó pode fazer é editar a lista dela — e é justamente quem mais quer que ela esteja certa.
- **Modelo de dados final:**

```
groups/{gid}                    name, date (AAAA-MM-DD), min, max, status: "open"|"drawn", ownerUid, createdAt, drawnAt
groups/{gid}/members/{token}    name, wishId, firstOpenedAt, revealedAt, createdAt
groups/{gid}/wishlists/{wishId} name, items: [{text, link}], updatedAt, createdAt
groups/{gid}/draws/{token}      gifteeWishId, gifteeName
```

- **Regras extras** (além das pedidas): "abriu" e "descobriu" só podem ser gravados **uma vez** e com a **hora do servidor** (ninguém falsifica a data); "descobriu" só depois do sorteio; depois do sorteio, nem a dona adiciona/remove pessoas (a não ser apagando o grupo inteiro); ninguém lista `draws`, nem a dona.
- **Renomear depois do sorteio** funciona: o nome que o amigo vê vem da lista de desejos, que é atualizada junto.
- **Participante usa o Firestore Lite** (SDK bem menor, sem tempo real) para abrir rápido em 4G fraco. O botão "Ver se o sorteio já saiu" confere de novo sem apagar a lista que a pessoa está digitando. Só o painel carrega o SDK completo e o login.
- **Sem framework**, como pedido. Não houve necessidade.
- **Fonte dos títulos:** [Fraunces](https://github.com/undercasetype/Fraunces) (licença OFL, arquivo em `fonts/`), auto-hospedada. Texto em fonte do sistema.
- **Sem dark mode**: o fundo já é verde-escuro e os cartões creme garantem contraste; um segundo tema não acrescentava para o público.
- **Login:** tenta janela pop-up; se o navegador bloquear, usa redirecionamento.

## Ideias para o futuro

- Restrições de casais ("Fulano não pode tirar Sicrana"): exigiria trocar o ciclo único por sorteio com restrições e um limite de tentativas.
- Mais de uma organizadora no mesmo grupo.

---

## Para quem programa

```
index.html            página única (painel na raiz; participante com ?g=&t=)
style.css             estilos (tokens de cor em :root)
app.js                roteamento + neve
participant.js        tela do participante
admin.js              painel da organizadora
ui.js                 escape de HTML, diálogos, cópia, datas, SVGs, confete, neve
messages.js           mensagens do WhatsApp
draw.js               lógica pura: códigos, sorteio (ciclo único), nomes, links, datas
sdk.js / sdk-lite.js  importações do Firebase via gstatic (v10.14.1)
firebase-config.js    configuração do seu projeto
firestore.rules       regras de segurança
test/                 testes
```

**Sorteio:** embaralha os códigos com Fisher-Yates usando `crypto.getRandomValues` (com amostragem por rejeição, sem viés) e forma **um ciclo único** (cada um dá para o próximo, o último para o primeiro). Isso garante: ninguém tira a si mesmo, todos tiram e são tirados uma vez, sem pares trocados (A↔B) e sem "última pessoa sem saída". Tudo gravado em um único `writeBatch`.

### Testes

```bash
npm install
```

```bash
npm run test:draw     # lógica do sorteio (Node)
```

```bash
npm run test:e2e      # ponta a ponta com Playwright + Firebase simulado; gera test/screenshots/
```

```bash
npm run test:rules    # regras no emulador oficial (precisa de Java)
```

Para ver o site localmente (com o Firebase de verdade configurado): `npm run serve` e abra <http://127.0.0.1:8000/>. Para o login Google funcionar localmente, `127.0.0.1` precisa estar nos domínios autorizados (o `localhost` já vem).
