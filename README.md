# Olimpo

Interface pessoal que substitui a secretária do Mac: abre quando o Mac liga, ocupa o ecrã inteiro e passa a ser o sítio onde tudo acontece — apps, projetos, ficheiros e Claude. É uma app Electron nova, separada do [Zeus](https://github.com/jds-dev-gen/zeus), feita a partir da base dele (sessões web, início de sessão da Google, empacotamento e assinatura). Está escrita para correr também em Linux, a fase seguinte do Olimpo.

## Instalar

**Versão pronta:** em *Releases*, cada versão traz `Olimpo-<versão>-mac-arm64.zip` (Apple Silicon) e `…-mac-x64.zip` (Intel). Abre o zip e arrasta o Olimpo para as Aplicações. Como a assinatura é ad-hoc (sem certificado da Apple), da primeira vez: clique direito › Abrir.

Depois disso o Olimpo atualiza-se sozinho: procura versões novas ao abrir e de 4 em 4 horas, confirma a soma de verificação e instala-a ao reiniciar (ou ao fechar). Desliga-se nas Definições.

**A partir do código:**

```bash
npm install
npm start
```

## Ligar o Claude (subscrição, sem chave de API)

1. Instala o Claude Code e inicia sessão: `claude login`.
2. Confirma que **não** há `ANTHROPIC_API_KEY` no `~/.zshrc` ou `~/.zprofile` (as Definições do Olimpo avisam se houver). O Olimpo tira-a do ambiente do Claude de qualquer forma, para nunca usar a API paga por engano.
3. Pronto: o Olimpo usa o Claude Code instalado no Mac através do Claude Agent SDK, no processo principal. O uso conta para o crédito do Agent SDK incluído no plano.

O Claude corre num processo à parte: se falhar, o Olimpo continua aberto e mostra o erro. Os detalhes ficam em `olimpo.log` (Definições › Ver registo de erros).

O Claude só é chamado para perguntas e pedidos. Tem ferramentas próprias e limitadas (procurar ficheiros, ver a Entrada, listar projetos, ver o espaço, abrir) e pode ler ficheiros só nas pastas do utilizador. Para mover ou mandar para o Lixo, **propõe** — quem confirma é o utilizador.

## Como se usa

| | |
|---|---|
| **⌥ Espaço** | Traz a barra do Claude de qualquer app (outra vez, ou Esc, volta para onde estavas) |
| Escrever no ecrã principal | Vai direto para a barra |
| **⌘K** | Barra do Claude |
| **⌘1 / ⌘2** | Pessoal / Trabalho |
| **Esc** | Volta ao ecrã principal |
| **⌘T / ⌘L / ⌘W** no Zeus | Separador novo / endereço / fechar separador |
| **⌘,** | Definições |

O menu **⋯** ao lado dos espaços tem Editar espaço, Novo projeto, Acrescentar app e Definições (onde também se esconde a Dock e os ícones da secretária, com confirmação e opção de desfazer).

## Universo (trocar de app)

Não há barra no ecrã. Para mudar de app chama-se o **Universo** à volta do ponteiro: o Olimpo é o sol, Zeus, Apolo e Ficheiros giram na órbita de dentro e as apps do espaço na de fora, junto com todas as outras apps abertas no Mac (estas com um anel tracejado; até 12 por fora). Numa terceira órbita, mais discreta, ficam os documentos abertos nas apps nesse espaço (precisa da autorização de Acessibilidade no Mac); escolher um volta à janela dele.

- **Um toque no ⌥** (Mac): carrega e larga só o ⌥. Escolhe com um clique, outro toque no ⌥, ou as setas e Enter (ou os números 1–8). Carregar ⌥ com outra tecla (para escrever @, [, {) não conta.
- **Manter ⌥ e mexer o rato** (Mac): o Universo abre onde o rato estava; empurra para a app e larga ⌥. Escrever com ⌥ (@, [, {) não o abre, porque o rato não se mexe.
- **⌥Tab**: mantém ⌥, carrega Tab, empurra o rato na direção da app e larga ⌥. Um toque rápido sem mexer volta à app anterior.
- **Canto inferior esquerdo**: encosta o rato ao canto e clica no planeta.
- O sol leva ao ecrã principal; a roda do rato muda de espaço; Esc fecha. Uma lua ao lado de um planeta quer dizer que a app está aberta.
- Atalho, canto e a barra antiga (desligada) nas Definições.

## Ecrã principal

O Continuar mostra uma imagem do que está em cada app: a janela das apps do Mac (o macOS pede uma vez a autorização "Gravação do ecrã"), a página do Apolo e das apps web, e a pré-visualização dos ficheiros. Desliga-se nas Definições.


Debaixo da barra do Claude ficam os mosaicos das apps: **Zeus, Apolo e Ficheiros sempre**, e depois as apps que juntares a cada espaço (+ Acrescentar; clique direito para tirar). Por baixo, o Continuar e os módulos do espaço (Projetos, Ficheiros, Entrada, Todas as apps…).

Cada espaço tem a sua **cor ambiente** (Oceano, Lavanda, Aurora, Floresta, Poente, Rubi, Areia, Grafite): ⋯ › Editar espaço e cor. Os espaços novos recebem uma cor ainda não usada.

**Ecrã dividido**: duas apps do Mac lado a lado (menu ⋯ › Ecrã dividido…, ou no Universo escolher uma app com ⇧ para a pôr ao lado da que está à frente). Uma divisória fina entre as duas arrasta-se para mudar o tamanho; ⇄ troca de lado; duplo clique acaba a divisão. O próprio Olimpo (o ecrã principal ou os Ficheiros) também pode ser um dos lados: a janela do Olimpo fica na sua metade e volta ao ecrã todo ao acabar; no Universo, ⇧ no sol põe o Olimpo ao lado da app atual. Precisa da autorização de Acessibilidade.

**Partilhar e Apagar**: no visor e no explorador (com algo selecionado) há "Partilhar" — no Mac abre o menu de partilha do sistema: Mail, Mensagens, AirDrop, Notas e as apps com extensão de partilha, como o WhatsApp — e "Apagar", que move para o Lixo depois de confirmar (⌘⌫).

**Visor de documentos**: PDF, fotos, vídeo, áudio e texto abrem dentro do Olimpo (clique no ficheiro, ou Espaço no explorador); os outros documentos aparecem pela pré-visualização do Quick Look. ← → passam ao ficheiro seguinte; Esc fecha; "Abrir na app" está sempre à mão.

**Ficheiros › Explorador**: separadores de pastas em cima, como no Windows (⌘T novo, ⌘W fechar, ⌃Tab passa ao seguinte, clique do meio numa pasta abre-a num separador novo). Arrastar ficheiros para um separador move-os para a pasta dele; a pairar por cima, o separador abre-se para largar numa subpasta.  favoritos, projetos e discos à esquerda; lista ou grelha; ordenar por nome, tamanho, data ou tipo; filtrar a pasta; selecionar vários (⌘ e ⇧); abrir, mudar o nome, pasta nova (⇧⌘N), copiar caminho, arrumar num projeto, perguntar ao Claude, mandar para o Lixo (⌘⌫, com confirmação); arrastar para outras apps; largar ficheiros na lista, numa pasta ou na barra lateral para os mover.

## O que está feito (fases do brief)

1. **Esqueleto e ecrã principal** — janela sem moldura no ecrã inteiro, fiel a `Simplificado.dc.html`; Pessoal/Trabalho; arranque com o Mac.
2. **Barra do Claude (local)** — atalho global; apps, projetos, ficheiros (Spotlight) e ações, agrupados e instantâneos.
3. **Zeus e Apolo** — painéis de vidro dentro do Olimpo, a crescer a partir do mosaico; ecrã inteiro ou lado a lado; Claude na página (resumir, nota para o Apolo, perguntar).
4. **Continuar e Projetos** — histórico por espaço + ficheiros recentes do Mac; cada projeto junta o quadro do Apolo e a pasta.
5. **Ficheiros — Encontrar e Entrada** — pesquisa por nome ou conteúdo, filtros de um toque, recentes, projetos, pastas, Entrada com arrumar por projeto (à mão ou com o Claude), arrastar ficheiros para outras apps.
6. **Ficheiros — Espaço** — varrimento em segundo plano (worker), barra por tipo, mapa de blocos clicável (squarified), sugestões (cache do DaVinci, vídeos sem abrir há 1 ano, transferências antigas, duplicados por conteúdo), sempre com revisão e confirmação; tudo vai para o Lixo.
7. **Apps do Mac e barra flutuante** — Acrescentar app (Mac e web), barra que substitui a Dock com apps abertas e ponto "a correr".
8. **Claude Agent SDK** — perguntas e pedidos na barra, em streaming, com botão para parar e propostas para confirmar.
9. **Módulos e Editar espaço** — pôr/tirar, P·M·A·G, arrastar, criar e apagar espaços.
10. **Afinações** — limpeza da secretária feita; falta vibrancy nativa e o AeroSpace (opcional).

### Diferenças em relação aos desenhos e ao brief

- A grelha dos módulos tem **5 colunas** (o desenho do Editar fala em 4) para o ecrã principal ficar igual ao `Simplificado` (Zeus e Apolo largos, Entrada e Todas as apps empilhadas).
- O **Zeus** é o Zeus instalado no Mac, com as tuas sessões e definições: o Olimpo abre-o, mostra os separadores dele no cartão e no Continuar, e manda-lhe os links clicados no Apolo e nas apps web (precisa do Zeus 0.27 ou mais recente). Com o Zeus 0.28 ou mais recente, o Zeus abre **dentro do Olimpo**, como o Apolo: a janela verdadeira do Zeus encaixa-se no painel, por baixo do cabeçalho do Olimpo (voltar e "Janela própria"); ao sair do painel volta ao tamanho de antes. Liga-se em Definições (por omissão o Zeus abre na sua própria janela). Só se o Zeus não estiver instalado é que o Olimpo usa o browser embutido.
- **Guardar no Apolo**: o Apolo não tem uma API conhecida, por isso o Claude escreve a nota, o Olimpo copia-a e abre o Apolo ao lado para a colar.
- Módulos ainda sem dados (Compras, Tarefas, Música, Jornal, Agenda, Notícias, Finanças) aparecem no catálogo como "Em breve".
- A barra flutuante usa vidro desenhado em CSS (mais opaco), não a vibrancy nativa do macOS.

## Estrutura

```
src/main/      processo principal: main.js (janelas, atalho, IPC), web.js (Zeus/Apolo/apps web),
               files.js (Spotlight, Entrada, mover), space.js + scan-worker.js (espaço em disco),
               search.js (barra local), claude.js (Agent SDK), apps.js (apps do Mac/Linux),
               store.js (JSON em ~/Library/Application Support/Olimpo), activity.js (Continuar)
src/preload/   ponte para a interface e preload das páginas web (vem do Zeus)
src/ui/        ecrã principal, painéis, Ficheiros, folhas e Editar espaço (HTML/CSS/JS sem dependências)
src/dock/      barra flutuante
```

- `npm test` — testes que não precisam do Electron (mapa de blocos, barra, Entrada, mover sem escrever por cima, Continuar, limites do Claude).
- `node package-mac.js all` — empacota para Mac em `out/` (o executável do Claude Code incluído no SDK fica de fora; usa-se o do Mac).
- `OLIMPO_DATA=<pasta>` muda a pasta dos dados (útil para testar sem mexer nos teus).

Ao chegar ao ramo `main` com a versão de `package.json` mudada, o GitHub Actions (`.github/workflows/release.yml`) testa, compila para os dois Macs e publica `v<versão>` em Releases.
