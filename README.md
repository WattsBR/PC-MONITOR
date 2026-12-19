# PC Monitor

Painel em tempo real dos recursos deste PC, acessível por qualquer aparelho da rede local.

**Página do projeto:** https://wattsbr.github.io/PC-Monitor/

## Download

Baixe o instalador **[PCMonitor-1.8.1-x64.msi](https://github.com/WattsBR/PC-Monitor/releases/latest/download/PCMonitor-1.8.1-x64.msi)**
(Windows 10/11 64 bits, ~20 MB; não precisa de Node.js). Todas as versões ficam em [Releases](https://github.com/WattsBR/PC-Monitor/releases).

1. Abra o `.msi` e confirme a permissão de administrador (só na instalação).
2. O ícone do PC Monitor aparece na bandeja do Windows; duplo clique abre o painel.
3. Para usar no celular, clique em **Parear celular ou tablet…** no menu da bandeja (ou em *Parear aparelho* no painel)
   e leia o QR code com a câmera. A rede Wi-Fi precisa estar marcada como **Privada** no Windows.

Da 1.6.0 em diante, o PC Monitor avisa quando sai uma versão nova e a instala com um clique (veja [Atualizações](#atualizações)).
Quem tem uma versão anterior precisa instalar a 1.6.0 manualmente uma vez.

## Pareamento e privacidade

No próprio PC (`localhost`) o painel abre direto. **Qualquer outro aparelho precisa ser pareado uma vez**: o PC mostra
um QR code e um código de 6 dígitos que vale por 5 minutos e só pode ser usado uma vez (5 tentativas erradas o anulam).
O aparelho recebe uma chave aleatória guardada num cookie `HttpOnly`; o PC guarda só o hash dela.
Os aparelhos pareados aparecem no diálogo *Parear aparelho*, de onde podem ser **renomeados** (por exemplo, para separar
o Safari do ícone da Tela de Início no iPhone) e revogados; um aparelho também pode se desparear pelo botão *Desparear*.

O servidor também recusa pedidos que cheguem a `localhost` com outro nome de host (proteção contra *DNS rebinding*)
e ações vindas de outros sites (checagem de `Origin` e `Content-Type`).

## Acesso de fora de casa (Tailscale)

Com o [Tailscale](https://tailscale.com/download) instalado no PC e no celular, na mesma conta, o painel abre de qualquer
lugar, sem abrir porta no roteador. O servidor detecta o endereço do Tailscale (`100.x.y.z`, numa placa chamada
"Tailscale"), e a janela **Parear aparelho** já abre nele (QR code e endereço). A rede de casa continua em
**Rede → Só em casa**.

- **Pareie pelo endereço do Tailscale.** O pareamento vale para o endereço usado: um aparelho pareado por
  `192.168.x.x` precisa parear de novo para abrir por `100.x.y.z`. Como o Tailscale também funciona em casa,
  pareando por ele um único endereço serve sempre. Na lista de aparelhos pareados, cada um aparece marcado como
  *Tailscale* ou *rede de casa*.
- **O pareamento continua obrigatório.** Estar na mesma conta do Tailscale só deixa o aparelho chegar à tela de pareamento.
- **Firewall:** não precisa mudar nada. A regra "PC Monitor" do instalador (sub-rede local) já deixa passar os aparelhos
  do Tailscale: testado com um iPhone pelo 4G, abrindo o PC Monitor 1.4.1 instalado. Na versão de código, a regra de
  `liberar-firewall.cmd` vale para o perfil *Privada*; confira se a rede "Tailscale" está como Privada em
  Configurações → Rede.

### Endereço seguro (https, sem porta) e app no iPhone

Com o HTTPS liberado na conta do Tailscale, o PC Monitor pode responder em **`https://<pc>.<sua-tailnet>.ts.net`**:
com cadeado, sem número de porta e só para aparelhos da sua conta do Tailscale. Por ele o painel vira um app no iPhone
(ícone na Tela de Início) e o modo painel consegue manter a tela acesa.

1. **Uma vez, na conta do Tailscale:** em [login.tailscale.com/admin/dns](https://login.tailscale.com/admin/dns), clique em
   **Enable HTTPS** (em *HTTPS Certificates*). O nome do PC passa a constar num registro público de certificados
   (Certificate Transparency); o endereço continua abrindo só para a sua conta.
2. **No PC Monitor:** em **Parear aparelho**, clique em **Ativar endereço seguro**. Não pede administrador. A partir daí a
   janela de pareamento já abre nesse endereço; **Desligar** desfaz.
3. **No iPhone, para usar como app:** abra o endereço no Safari, toque em **Compartilhar → Adicionar à Tela de Início**,
   abra pelo ícone e digite o código **no ícone**. O ícone tem pareamento próprio, separado do Safari (testado num
   iPhone): por isso, no Safari do iPhone, o link do QR code não pareia sozinho e mostra essas instruções; quem quiser
   usar só o Safari toca em **Parear**. Pareado pelo ícone, o aparelho aparece como "iPhone (Tela de Início)".

Como funciona: o PC Monitor liga o [Tailscale Serve](https://tailscale.com/kb/1312/serve) (`tailscale serve --bg
--https=443 http://127.0.0.1:6050`), que entrega os pedidos numa **porta exclusiva** (`127.0.0.1:6050`, ou
`PORT` + 1000). Tudo o que chega por ela é tratado como aparelho de fora, e o endereço real do aparelho (100.x) vem do
cabeçalho `X-Forwarded-For`, que o Serve sempre reescreve.

> **Não aponte o Tailscale Serve para a porta 5050.** O Serve repassa o cabeçalho `Host` que o aparelho mandar e
> entrega o pedido a partir de 127.0.0.1; até a 1.6.0, um aparelho da tailnet com `Host: localhost` passava por
> "este PC", sem pareamento. A 1.7.0 recusa qualquer pedido com cabeçalhos de proxy como "este PC" e, se encontrar o
> Serve apontado para a 5050, oferece **Corrigir** na janela de pareamento.

## Modo painel

O botão **Modo painel** mostra uma tela compacta em tela cheia, pensada para um celular ou tablet fixo na mesa:
CPU, RAM, GPU, temperatura, rede, latência, bateria e cotas de IA, com relógio. A escolha fica salva no aparelho.
O painel pode ser adicionado à tela inicial (manifesto PWA). Manter a tela acesa automaticamente só funciona em
conexão segura (no próprio PC); no celular, aumente o tempo de tela do aparelho.

## Alertas

O servidor confere a cada segundo, mesmo sem nenhum painel aberto, se algo precisa de atenção. Quando precisa, mostra
um aviso no topo do painel e do modo painel, em todos os aparelhos, e uma **notificação do Windows** pelo ícone da bandeja.
O alerta some sozinho quando o problema passa; o **×** esconde um aviso neste aparelho até ele acabar.

| Alerta | Quando dispara | Quando some |
| --- | --- | --- |
| Temperatura alta | algum sensor real (zona térmica do Windows ou LibreHardwareMonitor) em 90 °C ou mais por 10 s | abaixo de 85 °C |
| Memória RAM quase esgotada | menos de 5% disponível ou memória comprometida em 95% ou mais, por 5 s (a mesma regra do selo *Pressão crítica*) | 8% disponível e comprometida abaixo de 92% |
| Disco quase cheio | unidade com menos de 10% livre, no máximo 20 GB (um HD de 4 TB só alerta abaixo de 20 GB) | 20% acima do limite |
| Cota de IA | Claude ou Codex em 90% ou mais em alguma janela (sessão de 5 h, semanal) | abaixo de 85% ou quando a janela renova |

A margem entre disparar e sumir evita que o aviso fique piscando quando o valor oscila perto do limite. Os limites são fixos
(`LIMITS` em `server/alerts.mjs`). Cada alerta que começa ou termina também vai para o log do servidor (`[alerta] …`).

### Avisos no celular

Um aparelho pareado pode receber cada alerta como **notificação**, mesmo com o app fechado: no painel do aparelho, toque
em **Avisos → Ligar avisos** e permita as notificações. Chega um aviso de teste na hora; **Enviar teste** e **Desligar**
ficam no mesmo lugar. Na lista de *Parear aparelho*, no PC, um sino marca quem recebe os avisos.

- **Precisa do endereço seguro** (https, seção *Endereço seguro* acima): o navegador só permite notificações em conexão
  segura. Pelo http da rede de casa, o botão explica isso.
- **iPhone:** só pelo ícone da Tela de Início (iOS 16.4 ou mais novo); o Safari não recebe notificações de sites.
  Android e Chrome/Edge/Firefox no computador funcionam direto.
- Cada alerta avisa uma vez quando começa. O mesmo alerta não é repetido dentro de 1 hora, nem quando o PC Monitor
  reinicia (uma atualização, por exemplo).
- **Como chega:** o PC entrega a notificação ao serviço de push do navegador do aparelho (Apple, Google, Mozilla ou
  Microsoft), que a repassa ao aparelho. Ela vai **cifrada** para aquele aparelho (padrão Web Push, RFC 8291): o serviço
  vê só que um aviso foi enviado, não o texto. O PC só envia para esses serviços. A chave que identifica o PC perante eles
  é criada na primeira vez e fica em `push.json`, na pasta de dados.
- Revogar o aparelho, desligar os avisos nele ou apagar o app desliga os avisos. Com o PC desligado ou travado, nenhum
  aviso sai.

## Atualizações

O PC Monitor consulta a [versão mais recente publicada no GitHub](https://github.com/WattsBR/PC-Monitor/releases/latest)
30 s depois de ligar e depois a cada 12 h. Quando há uma versão nova:

- o painel mostra uma faixa **"PC Monitor X disponível"**, com *Ver novidades* e *Instalar agora*. Nos aparelhos pareados a
  faixa só avisa: a instalação pede a confirmação de administrador do Windows, que só pode ser dada no próprio PC;
- o ícone da bandeja mostra uma notificação do Windows (uma vez por versão); clicar nela mostra as novidades e pergunta se
  instala agora.

Para buscar na hora: **Buscar atualizações** ao lado da versão, no cabeçalho do painel (só no próprio PC), ou
**Buscar atualizações…** no menu da bandeja. A busca automática pode ser desligada no menu da bandeja
(*Buscar atualizações automaticamente*).

Ao clicar em **Instalar agora**:

1. o servidor baixa o MSI para `%LOCALAPPDATA%\PC Monitor\updates` e confere o SHA-256 que o GitHub publica para o arquivo.
   Se não conferir, o arquivo é apagado e nada é instalado;
2. a bandeja confere de novo (pasta, nome, SHA-256, que o MSI é do PC Monitor pelo `UpgradeCode` e que é mais novo que o
   instalado) e abre o instalador;
3. o Windows pede a confirmação de administrador; o instalador fecha o PC Monitor, instala e o reabre. Os aparelhos
   pareados e as preferências continuam, e o painel aberto recarrega sozinho na versão nova.

Nada é instalado sem um clique de alguém no PC. A consulta ao GitHub não envia dados do PC: o GitHub vê só o IP e a
versão instalada (no `User-Agent`). O log da instalação fica em `%LOCALAPPDATA%\PC Monitor\updates\install-<versão>.log`.

**Para publicar uma versão** que os PCs encontrem: crie a release no GitHub com a tag `vX.Y.Z`, sem marcar *pre-release*,
e anexe **um único** `PCMonitor-X.Y.Z-x64.msi` da mesma versão (`npm run msi`). Rascunhos e *pre-releases* são ignorados.
Como quem publica uma release passa a entregar programa a todos os PCs, mantenha a verificação em duas etapas ligada nas
contas com acesso ao repositório.

## Encerrar processos

Clique num processo do cartão **Processos** (ou em **Todos os processos**, com busca e agrupamento por nome) para encerrá-lo
do PC ou de um aparelho pareado, sem abrir o Gerenciador de Tarefas:

- **Fechar** pede ao programa para fechar, como clicar no X (ele pode perguntar se você quer salvar);
- **Forçar** encerra na hora, junto com os processos filhos; com vários processos de mesmo nome, dá para forçar todos de uma vez.

Ficam bloqueados os processos essenciais do Windows (System, csrss, winlogon, lsass, svchost, dwm, antivírus…) e o próprio
PC Monitor. Antes de encerrar, o servidor confere se o PID ainda pertence ao mesmo programa. Processos abertos como
administrador não podem ser encerrados, porque o PC Monitor roda como usuário comum. Cada encerramento fica registrado no
log do servidor, com o aparelho que pediu.

## Cotas de IA

| Serviço | De onde vem | Atualização |
| --- | --- | --- |
| **Claude** (Pro/Max) | login do Claude Code em `~/.claude/.credentials.json`, consultando `api.anthropic.com/api/oauth/usage` (o mesmo endpoint do `/usage`) | a cada 3 min |
| **Codex** (ChatGPT Plus/Pro) | último `rate_limits` gravado pelo Codex CLI em `~/.codex/sessions` — sem rede | quando você usa o Codex |

O token do Claude é só lido: nunca é renovado, gravado ou enviado a outro lugar além da Anthropic. Se o login expirar,
use o Claude Code uma vez para renová-lo. O endpoint não é documentado e pode mudar. A marca em cada barra é o
**ritmo uniforme** (quanto já teria sido usado se o consumo fosse constante até a renovação).

## Rodar

```
iniciar.cmd          (ou: npm install && npm run build && npm start)
```

Abra `http://localhost:5050` aqui, ou o endereço `http://<ip-da-rede>:5050` que o servidor imprime ao iniciar
(no celular/outro PC da mesma rede).

Se outros aparelhos não conseguirem abrir, execute `liberar-firewall.cmd` **como administrador**
(cria a regra de entrada TCP 5050 apenas no perfil de rede *Privada*). A rede Wi-Fi precisa estar marcada como Privada no Windows.

Testes: `npm test` (Vitest; servidor e interface, sem tocar no PC: nenhum processo é encerrado e nenhum dado real é lido; arquivos só em pastas temporárias).
O GitHub roda os testes e o build em cada pull request.

Desenvolvimento com hot reload: `npm run dev` (Vite em `:5173`, proxy de `/api` para `:5050`).
Se o PC Monitor instalado já estiver usando a 5050, rode em outra porta: `$env:PORT=5051; npm run dev`
(o servidor e o proxy do Vite usam a mesma variável).

## Instalador MSI

```
npm run msi          →  installer\out\PCMonitor-<versão>-x64.msi
```

O build usa só o que vem com o Windows (compilador C# do .NET Framework, `makecab`, `msi.dll`) e o Node.js
instalado nesta máquina, que é empacotado junto — o PC de destino não precisa de Node.

O MSI (Windows 64 bits, pede UAC):

- instala em `C:\Program Files\PC Monitor` com atalhos no Menu Iniciar e na Área de Trabalho;
- cria a regra de firewall "PC Monitor" (TCP 5050, somente a sub-rede local) e a remove na desinstalação;
- abre o **PCMonitor.exe** ao final: ícone na bandeja que mantém o servidor rodando em segundo plano
  (duplo clique abre o painel; menu com copiar endereço da rede, iniciar com o Windows, buscar atualizações, reiniciar
  servidor, log e sair);
- liga "Iniciar com o Windows" na primeira execução (desligável no menu da bandeja);
- atualiza versões anteriores automaticamente — para publicar uma nova, aumente `version` no `package.json` e veja
  [Atualizações](#atualizações).

Log do servidor: `%LOCALAPPDATA%\PC Monitor\server.log`. Instalação silenciosa: `msiexec /i PCMonitor-1.0.0-x64.msi /qn`
(nesse modo o app não é aberto automaticamente; ele inicia no próximo login ou pelo atalho).

## O que é mostrado

| Área | Fonte |
| --- | --- |
| CPU total e por thread: uso, utilidade, frequência real, estacionamento | PDH `Processor Information` |
| Memória: composição (em uso / modificada / em espera / livre), histórico, pressão, comprometida, comprimida, pools do kernel, paginação, arquivo de paginação, reservada p/ hardware; slots (total, ocupados, livres), cada pente (canal/slot, capacidade, tipo, velocidade, part number) e capacidade máxima suportada | PDH `Memory` e `Process V2(Memory Compression)`, WMI `Win32_PhysicalMemory` / `Win32_PhysicalMemoryArray` / `Win32_PageFileUsage` |
| Bateria: %, carregando/descarregando, W, tensão, tempo restante, saúde, desgaste, ciclos, química | WMI `root\wmi BatteryStatus`, `powercfg /batteryreport` |
| Temperaturas (zonas ACPI) | PDH `Thermal Zone Information` |
| GPU: cada placa separada (integrada e dedicada), carga por engine incluindo CUDA, memória dedicada usada / VRAM total, compartilhada, driver, tela | DXGI (lista as placas e o LUID), PDH `GPU Engine` / `GPU Adapter Memory` |
| Discos: uso, leitura/escrita, atividade, modelo e saúde | PDH `PhysicalDisk`, `MSFT_PhysicalDisk` |
| Rede: download/upload, velocidade do link; tipo de conexão (Wi-Fi ou Ethernet), adaptador, IP deste PC, gateway, DNS, rede Wi-Fi (SSID, banda, padrão, sinal) | PDH `Network Interface`, `MSFT_NetAdapter`, `Win32_NetworkAdapterConfiguration`, `netsh wlan` |
| Processos: top por CPU ou por RAM privada, lista completa, encerrar (fechar ou forçar) | PDH `Process V2`, `taskkill` |
| Latência de internet, jitter e perda | conexão TCP a `1.1.1.1:443` a cada 3 s |
| Cotas de IA (Claude, Codex) | veja [Cotas de IA](#cotas-de-ia) |

Tudo funciona sem administrador e em Windows de qualquer idioma (contadores em inglês via `PdhAddEnglishCounter`).

### Rotação dos coolers (RPM) e temperatura real do CPU

O Windows não expõe RPM de cooler nem a temperatura do die sem um driver. Para isso:

1. Baixe o [LibreHardwareMonitor](https://github.com/LibreHardwareMonitor/LibreHardwareMonitor/releases/latest) (use o link oficial no GitHub) e rode **como administrador**.
2. Em *Options → Remote Web Server*, ative (porta padrão 8085).

O servidor detecta automaticamente `http://127.0.0.1:8085/data.json` e o painel passa a mostrar coolers, temperaturas de CPU/GPU/SSD e potência.
Em notebooks, a leitura dos fans depende do suporte do LibreHardwareMonitor ao controlador do fabricante.

## Configuração

Variáveis de ambiente: `PORT` (5050), `HOST` (0.0.0.0), `LHM_URL`, `AGENT_INTERVAL_MS` (1000),
`PING_HOST` (1.1.1.1), `PING_PORT` (443), `PCMON_DATA` (`%LOCALAPPDATA%\PC Monitor`: aparelhos pareados e cache das cotas),
`CLAUDE_CONFIG_DIR`, `CODEX_HOME`, `TS_PORT` (`PORT` + 1000: porta exclusiva do endereço seguro do Tailscale, só em
127.0.0.1), `TAILSCALE_CLI` (caminho do `tailscale.exe`), `PCMON_UPDATE_URL` (onde buscar atualizações; padrão: a API de releases do
GitHub. Serve para testar a atualização com um servidor local).

## Estrutura

```
server/index.mjs        servidor HTTP + SSE (/api/stream, /api/snapshot), sem dependências
server/auth.mjs         pareamento de aparelhos (código + cookie), checagens de origem
server/quotas.mjs       cotas de IA (Claude via OAuth do Claude Code, Codex via logs locais)
server/ping.mjs         latência TCP
server/processes.mjs    encerrar processos (lista de protegidos, checagem de PID)
server/alerts.mjs       alertas (limites, atraso e margem para não piscar)
server/lan.mjs          endereços oferecidos aos aparelhos (rede local, depois Tailscale)
server/lhm.mjs          leitura do data.json do LibreHardwareMonitor
server/tailscale.mjs    endereço seguro do Tailscale (status, HTTPS da conta, liga/desliga o Tailscale Serve)
server/push.mjs         avisos no celular (Web Push: chaves VAPID, mensagem cifrada, envio ao serviço de push)
server/update.mjs       atualizações (consulta ao GitHub, download conferido pelo SHA-256, pedido de instalação)
server/http.mjs         caminho dos arquivos estáticos (preso à pasta dist) e leitura do corpo JSON (limite de 4 KB)
*.test.mjs, *.test.ts   testes automáticos, ao lado do arquivo que testam (npm test)
.github/workflows/      CI: testes e build em cada push e pull request
server/agent.ps1        coletor de sensores (uma linha JSON por amostra)
public/                 manifesto PWA, ícones e service worker
src/components/ui/      card, gráficos SVG e o painel (system-bento.tsx)
CHANGELOG.md            o que mudou em cada versão e quem fez
```

## Colaboração

O projeto é do **Walter** (`WattsBR`) e tem um colaborador, **abfa**. Para ficar claro quem fez o quê:

- cada mudança entra no [CHANGELOG.md](CHANGELOG.md), em *Não lançado*; as do abfa levam a marca **[abfa]**;
- os commits do abfa saem com o autor `abfa`, então `git log --author=abfa` lista só o que ele mudou;
- o abfa trabalha em branches próprios e abre pull request para o Walter revisar antes de entrar na `main`.
