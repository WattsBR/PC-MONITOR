# Histórico de mudanças

Quem fez cada mudança:

- **Walter** (`WattsBR`): criador do projeto, autor de todas as versões até a 1.4.1.
- **abfa**: colaborador a partir da 1.4.1. Toda mudança dele leva a marca **[abfa]**, aqui e na autoria dos commits.

Itens sem marca são do Walter. Novas entradas entram em *Não lançado* até virarem uma versão
(a versão sobe no `package.json`, no `README.md` e em `docs/index.html`).

## Não lançado

(nada ainda)

## 1.8.2 · 19/12/2026

- **[abfa]** iPhone com o app instalado na Tela de Início: o topo do painel não fica mais embaixo do relógio e da
  Dynamic Island. A página reserva as áreas seguras do iOS (topo, cantos e barra de gestos), e uma faixa escura atrás do
  relógio esconde o conteúdo ao rolar, para as horas continuarem legíveis. Vale também para o modo painel e para as
  janelas de pareamento e de processos (`src/index.css`, utilitários `min-h-safe` e `p-safe-4`).

## 1.8.1 · 19/12/2026

- **[abfa]** Renomear aparelho pareado (janela *Parear aparelho*, botão **Renomear** ao lado de **Revogar**): o nome vira
  um campo; Enter salva, Esc cancela. Útil quando vários aparelhos têm o mesmo nome, como os iPhones pareados antes da
  1.7.0, que não sabiam separar o Safari do ícone da Tela de Início. Rota `PATCH /api/devices/<id>`, só neste PC; a
  troca vai para o log (`[pareamento] aparelho renomeado: …`).
- **[abfa]** Nome de aparelho, no pareamento e ao renomear, fica numa linha só: quebras de linha e caracteres de controle
  viram espaço (`server/auth.mjs`, `cleanName`). Antes, um nome com quebra de linha ia assim para a lista e para o log.

## 1.8.0 · 19/12/2026

Os alertas do PC chegam no celular como notificação, mesmo com o app fechado.

- **[abfa]** Avisos no celular (`server/push.mjs`, botão **Avisos** no painel do aparelho; README, *Avisos no celular*).
  - Um aparelho pareado liga os avisos em **Avisos → Ligar avisos**; chega um aviso de teste na hora. Cada alerta novo
    (temperatura, memória, disco, cota de IA) vira uma notificação; tocar nela abre o painel. O mesmo alerta não se repete
    dentro de 1 hora, nem quando o servidor reinicia.
  - Padrão Web Push sem dependências, só com o `crypto` do Node: chaves VAPID (RFC 8292) criadas na primeira vez em
    `push.json`, e mensagem cifrada para cada aparelho (RFC 8291, aes128gcm; teste com o exemplo da própria RFC). O
    serviço de push (Apple, Google, Mozilla, Microsoft) não vê o texto. Entrega testada num Chrome real pelo serviço do
    Google, com o service worker recebendo o texto decifrado.
  - Só aceita inscrições desses serviços (https, sem porta), para um aparelho pareado não conseguir fazer o PC mandar
    pedidos para outro endereço, como o roteador. A inscrição fica junto do aparelho em `devices.json` e sai quando ele é
    revogado; o mesmo navegador pareado de novo leva a inscrição consigo, para não avisar em dobro. Uma inscrição que o
    serviço dá como encerrada (404/410) é apagada.
  - Precisa do endereço seguro (https). No iPhone, só pelo ícone da Tela de Início; o botão explica o que falta em cada
    caso (http, Safari, notificações bloqueadas). No PC, a lista de aparelhos pareados mostra um sino em quem recebe.

## 1.7.0 · 19/12/2026

Endereço seguro pelo Tailscale (`https://<pc>.<tailnet>.ts.net`, com cadeado e sem porta), que transforma o painel num
app no iPhone, e uma correção de segurança para quem usa o Tailscale Serve. Primeira versão entregue pela atualização
automática da 1.6.0.

- **[abfa]** **Segurança:** um pedido que chega por um proxy nunca é tratado como "este PC" (`server/auth.mjs`,
  `viaProxy`). O Tailscale Serve repassa o cabeçalho `Host` que o aparelho mandar e entrega o pedido a partir de
  127.0.0.1; com o Serve apontado para a porta do PC Monitor, um aparelho da tailnet que mandasse `Host: localhost`
  entrava sem pareamento, com acesso de "este PC" (encerrar processos, parear aparelhos). Achado em 19/12/2026 num teste
  com o Serve ligado à mão (nenhuma versão do PC Monitor liga o Serve antes desta); o Serve foi desligado na hora e o
  ataque reproduzido antes e depois da correção. Agora qualquer pedido com `X-Forwarded-*`, `Forwarded` ou
  `Tailscale-*` é de fora, e o endereço seguro usa uma porta exclusiva (abaixo).
- **[abfa]** Endereço seguro (`server/tailscale.mjs`, janela *Parear aparelho*; README, *Endereço seguro*).
  - Com o HTTPS liberado na conta do Tailscale, **Ativar endereço seguro** liga o Tailscale Serve
    (`tailscale serve --bg --https=443 http://127.0.0.1:6050`), sem pedir administrador. **Desligar** desfaz.
  - O Serve aponta para uma **porta exclusiva** (`127.0.0.1:6050`, `PORT` + 1000, `TS_PORT`), onde todo pedido é de
    fora e o endereço real do aparelho vem do `X-Forwarded-For` (o Serve sempre o reescreve; testado). Os aparelhos
    aparecem com o endereço 100.x, não 127.0.0.1, e o cookie de pareamento ganha `Secure`.
  - A janela de pareamento abre no endereço seguro quando ele está ligado; mostra o que falta quando não está (link para
    liberar o HTTPS na conta, com o aviso do registro público de certificados), e oferece **Corrigir** quando encontra o
    Serve apontado para a porta principal. Não mexe numa configuração do Serve que seja de outro programa.
  - iPhone: o ícone da Tela de Início tem pareamento próprio, separado do Safari (testado). No Safari do iPhone, o link
    do QR code não pareia mais sozinho: mostra como adicionar o ícone e parear por ele, com o código; **Parear** continua
    disponível para quem quer só o Safari. Pareado pelo ícone, o aparelho sugere o nome "iPhone (Tela de Início)".
  - Por HTTPS, o modo painel consegue manter a tela acesa no celular (o recurso já existia, só faltava conexão segura).
  - Aparelhos pareados pelo Serve antes desta versão (endereço 127.0.0.1) aparecem marcados como *Tailscale*.
- **[abfa]** Pareamento pelo Tailscale por padrão (`src/components/ui/pairing.tsx`): quando o PC tem Tailscale, a
  janela *Parear aparelho* já abre no endereço dele, que funciona em casa e na rua com um pareamento só. Antes abria na
  rede de casa, e quem pareava por ali precisava parear de novo para usar fora. A rede de casa continua em *Rede*, agora
  chamada "Só em casa", com um aviso de que por ela o painel não abre na rua. Na lista de aparelhos pareados, cada um
  aparece marcado como *Tailscale* ou *rede de casa* (antes eram dois "iPhone" iguais). Funções `defaultPairIndex` e
  `deviceVia` em `src/lib/net.ts`, com testes.

## 1.6.0 · 19/12/2026

O PC Monitor passa a se atualizar: avisa quando sai uma versão nova e a instala com um clique. Quem tem a 1.5.0 ou
anterior precisa instalar esta manualmente uma vez; daí em diante, as próximas chegam pelo próprio programa.

- **[abfa]** Atualizações (`server/update.mjs`, bandeja, painel; README, seção *Atualizações*).
  - O servidor consulta a release mais recente do GitHub 30 s depois de ligar e a cada 12 h. Aceita só uma release
    liberada (sem *pre-release* nem rascunho) com um único `PCMonitor-X.Y.Z-x64.msi` da mesma versão da tag, baixado do
    repositório oficial e com o SHA-256 publicado pelo GitHub. "Buscar atualizações" consulta na hora (no máximo uma vez
    a cada 30 s).
  - Painel: faixa "PC Monitor X disponível" com *Ver novidades* e *Instalar agora* (este só no próprio PC), andamento
    do download, e **Buscar atualizações** ao lado da versão no cabeçalho. O painel recarrega sozinho quando o servidor
    volta com outra versão.
  - Bandeja: notificação do Windows uma vez por versão; clicar mostra as novidades e pergunta se instala. Menu com
    *Buscar atualizações…* e *Buscar atualizações automaticamente* (desligável; a preferência fica em
    `%LOCALAPPDATA%\PC Monitor\update.json`).
  - Instalar: o servidor baixa o MSI para `%LOCALAPPDATA%\PC Monitor\updates` e confere o SHA-256; a bandeja confere de
    novo (pasta, nome, SHA-256, `UpgradeCode` do PC Monitor, versão mais nova que a instalada) e abre o instalador.
    O instalador é aberto por um `cmd` que termina logo, porque o MSI fecha o PC Monitor com `taskkill /T`, que levaria
    junto um instalador aberto direto pela bandeja. A janela é a normal (sem `/passive`), a única em que o MSI roda o
    `LaunchApp` e reabre o PC Monitor no fim.
  - `PCMON_UPDATE_URL` aponta a busca para outro servidor, para testar sem publicar nada.
  - Testado de ponta a ponta com um servidor local no papel do GitHub: 1.5.98 instalada achou a 1.5.99, o *Instalar
    agora* do painel baixou e conferiu o MSI e abriu o instalador em 2,5 s, e depois da confirmação do Windows o
    PC Monitor voltou sozinho como 1.5.99, cerca de 5 s fora do ar.
- **[abfa]** O log do servidor (`server.log`) mostrava acentos estragados ("versÃ£o"): a bandeja lia a saída do Node
  na codificação do Windows, e agora lê em UTF-8.
- **[abfa]** CI (`.github/workflows/ci.yml`): `actions/checkout` e `actions/setup-node` passam da v4 para a v5. A v4
  roda em Node 20, que o GitHub está descontinuando e já marcava com aviso; a v5 roda em Node 24. Não muda nada no
  programa.
- **[abfa]** O cabeçalho do painel mostra a versão e a data dela, abaixo da linha do Windows: "PC Monitor 1.5.0 ·
  19/12/2026". A versão vem do servidor (`/api/me`); a data é o dia em que o painel foi compilado, gravada pelo Vite
  (`__BUILD_DATE__` em `vite.config.ts`), então no MSI é o dia em que a versão foi gerada, sem nada a atualizar à mão.

## 1.5.0 · 19/12/2026

Primeira versão com a colaboração do abfa. Destaques: alertas (no painel e como notificação do Windows), acesso
pelo Tailscale de fora de casa e uma correção de segurança importante (quem usa a 1.4.1 deve atualizar).
O MSI passa a levar o Node.js 24 (o 20 chegou ao fim do suporte em abril de 2026).

- **[abfa]** Versão 1.5.0: `package.json`, link de download do README e página do projeto (`docs/`), com os novos
  recursos na lista e no FAQ.
- **[abfa]** Correção de segurança: **um único pedido derrubava o servidor**, sem precisar de pareamento (a rota dos
  arquivos do painel é aberta para a rede). `GET /%E0` (escape inválido no `decodeURIComponent`) e
  `GET http://[/` (endereço inválido no `new URL`) lançavam exceção fora de qualquer `try`; a bandeja reinicia o
  servidor só 5 vezes, então 6 pedidos deixavam o PC Monitor fora do ar. Agora esses pedidos recebem 400, e qualquer
  erro inesperado ao tratar um pedido vira 500 em vez de derrubar o processo.
- **[abfa]** Correção: a checagem `file.startsWith(DIST)` aceitava uma pasta vizinha com nome começando por `dist`
  (`/..%2Fdist-old%2Farquivo`). Não havia pasta assim no projeto nem na instalação, mas a checagem agora usa
  `path.relative`. Um corpo JSON acima de 4 KB derrubava a conexão sem resposta e deixava a leitura pendente para
  sempre; agora responde 413 "Pedido grande demais.". Código em `server/http.mjs`, com testes.

- **[abfa]** Testes automáticos: `npm test` (Vitest, nova dependência só de desenvolvimento) com 61 testes do servidor
  (pareamento e proteções, encerrar processos com `taskkill` simulado, cotas do Claude e do Codex, endereços de rede,
  LibreHardwareMonitor, alertas) e da interface (sensores, rede, formatação, histórico da GPU). CI no GitHub Actions
  roda testes e build em cada push e pull request. Para testar sem subir o servidor, `flattenLhm` e a lista de
  endereços saíram do `index.mjs` para `server/lhm.mjs` e `server/lan.mjs`; o código é o mesmo.

- **[abfa]** Acesso pelo Tailscale, de fora de casa: o servidor passa a listar o endereço `100.x` da placa "Tailscale"
  (depois dos endereços da rede local, marcado com `kind: "tailscale"`), e o diálogo *Parear aparelho* oferece
  "Tailscale (de qualquer lugar)", com QR code e instruções próprias. O firewall não muda: a regra atual do MSI já
  deixa os aparelhos do Tailscale passarem. O pareamento continua obrigatório. Seção *Acesso de fora de casa* no README.

- **[abfa]** Alertas: temperatura alta, RAM quase esgotada, disco quase cheio e cota de IA no fim. O servidor avalia a
  cada amostra (`server/alerts.mjs`), mesmo sem painel aberto; o aviso aparece no topo do painel e do modo painel
  (`src/components/ui/alerts.tsx`) e como notificação do Windows pela bandeja, que consulta a nova rota `/api/alerts`.
  Limites fixos, documentados na seção *Alertas* do README. Primeiros testes automáticos do projeto: `npm test`.
- **[abfa]** Correção na bandeja: as consultas ao servidor usavam `localhost`, que no .NET tenta o IPv6 primeiro e leva
  ~2 s para cair no IPv4 — mais que o limite de 1,5 s. Por isso "Copiar endereço da rede" e o aviso de início não
  mostravam o IP da rede. Agora a bandeja consulta `127.0.0.1` (o navegador continua abrindo `localhost`).

- **[abfa]** Correção: o gráfico de cada GPU (no painel e no modo painel) caía para 0 % depois de 90 segundos
  com a página aberta. O navegador montava os pontos novos do histórico sem o uso por placa (`gpuBy`), que só
  vinha no carregamento inicial (`src/hooks/use-system-stream.ts`).

- **[abfa]** `npm run dev` respeita a variável `PORT`: o proxy de `/api` do Vite (`vite.config.ts`) passou a usar a
  mesma porta do servidor, em vez de 5050 fixo. Assim dá para desenvolver com o PC Monitor instalado rodando na 5050:
  `set PORT=5051 && npm run dev` (cmd) ou `$env:PORT=5051; npm run dev` (PowerShell). Sem `PORT`, nada muda.

- **[abfa]** `npm run msi` não derruba mais o `npm run dev` aberto: o Vite vigiava `installer/out`, e o build copia
  para lá o `node.exe` (travado pelo Windows), o que encerrava o dev com `EBUSY`. Agora essa pasta fica fora do watch
  (`vite.config.ts`).

## 1.4.1 · 17/12/2026

- Temperaturas ignoram valores que o LibreHardwareMonitor publica em °C mas não são medições (limites de alarme dos
  pentes DDR5 e do SSD, resolução do sensor); o "mais quente" e a máxima do modo painel deixam de mostrar 85 °C.
- SSD mostra só a temperatura composta; nomes mais claros (Processador, Memória RAM · pente N, Disco · modelo…).
- Com o LibreHardwareMonitor conectado e sem coolers, o rodapé avisa que é comum em notebooks.
- Link oficial do LibreHardwareMonitor no card de temperaturas, na página e no README.

## 1.4.0 · 17/12/2026

- Rede: Wi-Fi ou Ethernet, adaptador, IP com prefixo e DHCP, gateway, DNS, SSID, banda, padrão e sinal.
- Memória: slots totais/ocupados/livres, cada pente e capacidade máxima informada pela BIOS.
- GPU: cada placa separada (DXGI + LUID), com motores incluindo CUDA, VRAM usada/total, driver e tela.
- Novo layout do painel; temperaturas com nomes compreensíveis; cartão de bateria oculto em desktops.

## 1.3.1 · 17/12/2026

- Modo painel não pede tela cheia ao abrir (evita o aviso do Chrome no Android); botão opcional de tela cheia.
- Bloco de temperatura oculto quando o PC não tem sensores.

## 1.3.0 · 17/12/2026

- Encerrar processos pelo painel: Fechar, Forçar e Forçar todos; lista completa com busca e agrupamento.
- Processos essenciais do Windows, antivírus e o próprio PC Monitor protegidos; checagem de PID; registro no log.

## 1.2.0 · 17/12/2026

- Pareamento de aparelhos por QR code e código de 6 dígitos; acesso livre só pelo `localhost`.
- Proteções contra DNS rebinding e ações vindas de outros sites.
- Modo painel de mesa (PWA), latência de internet com jitter e perda, cotas de IA do Claude e do Codex.

## 1.1.0 · 17/12/2026

- Primeira versão: servidor Node + agente PowerShell com streaming SSE, memória RAM detalhada,
  instalador MSI com app de bandeja e página no GitHub Pages.
