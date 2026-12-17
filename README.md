# PC Monitor

Painel em tempo real dos recursos deste PC, acessível por qualquer aparelho da rede local.

**Página do projeto:** https://wattsbr.github.io/PC-MONITOR/

## Download

Baixe o instalador **[PCMonitor-1.1.0-x64.msi](https://github.com/WattsBR/PC-MONITOR/releases/latest/download/PCMonitor-1.1.0-x64.msi)**
(Windows 10/11 64 bits, ~20 MB; não precisa de Node.js). Todas as versões ficam em [Releases](https://github.com/WattsBR/PC-MONITOR/releases).

1. Abra o `.msi` e confirme a permissão de administrador (só na instalação).
2. O ícone do PC Monitor aparece na bandeja do Windows; duplo clique abre o painel.
3. Em outro aparelho da mesma rede, abra o endereço mostrado em *Copiar endereço da rede* no menu da bandeja
   (a rede Wi-Fi precisa estar marcada como **Privada** no Windows).

## Rodar

```
iniciar.cmd          (ou: npm install && npm run build && npm start)
```

Abra `http://localhost:5050` aqui, ou o endereço `http://<ip-da-rede>:5050` que o servidor imprime ao iniciar
(no celular/outro PC da mesma rede).

Se outros aparelhos não conseguirem abrir, execute `liberar-firewall.cmd` **como administrador**
(cria a regra de entrada TCP 5050 apenas no perfil de rede *Privada*). A rede Wi-Fi precisa estar marcada como Privada no Windows.

Desenvolvimento com hot reload: `npm run dev` (Vite em `:5173`, proxy de `/api` para `:5050`).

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
  (duplo clique abre o painel; menu com copiar endereço da rede, iniciar com o Windows, reiniciar servidor, log e sair);
- liga "Iniciar com o Windows" na primeira execução (desligável no menu da bandeja);
- atualiza versões anteriores automaticamente — para publicar uma nova, aumente `version` no `package.json`.

Log do servidor: `%LOCALAPPDATA%\PC Monitor\server.log`. Instalação silenciosa: `msiexec /i PCMonitor-1.0.0-x64.msi /qn`
(nesse modo o app não é aberto automaticamente; ele inicia no próximo login ou pelo atalho).

## O que é mostrado

| Área | Fonte |
| --- | --- |
| CPU total e por thread: uso, utilidade, frequência real, estacionamento | PDH `Processor Information` |
| Memória: composição (em uso / modificada / em espera / livre), histórico, pressão, comprometida, comprimida, pools do kernel, paginação, arquivo de paginação, módulos, reservada p/ hardware | PDH `Memory` e `Process V2(Memory Compression)`, WMI `Win32_PhysicalMemory` / `Win32_PageFileUsage` |
| Bateria: %, carregando/descarregando, W, tensão, tempo restante, saúde, desgaste, ciclos, química | WMI `root\wmi BatteryStatus`, `powercfg /batteryreport` |
| Temperaturas (zonas ACPI) | PDH `Thermal Zone Information` |
| GPU: carga por engine, memória dedicada/compartilhada, driver, tela | PDH `GPU Engine` / `GPU Adapter Memory` |
| Discos: uso, leitura/escrita, atividade, modelo e saúde | PDH `PhysicalDisk`, `MSFT_PhysicalDisk` |
| Rede: download/upload, velocidade do link | PDH `Network Interface` |
| Processos: top por CPU ou por RAM privada (alternável no cartão) | PDH `Process V2` |

Tudo funciona sem administrador e em Windows de qualquer idioma (contadores em inglês via `PdhAddEnglishCounter`).

### Rotação dos coolers (RPM) e temperatura real do CPU

O Windows não expõe RPM de cooler nem a temperatura do die sem um driver. Para isso:

1. Baixe o [LibreHardwareMonitor](https://github.com/LibreHardwareMonitor/LibreHardwareMonitor/releases) e rode **como administrador**.
2. Em *Options → Remote Web Server*, ative (porta padrão 8085).

O servidor detecta automaticamente `http://127.0.0.1:8085/data.json` e o painel passa a mostrar coolers, temperaturas de CPU/GPU/SSD e potência.
Em notebooks, a leitura dos fans depende do suporte do LibreHardwareMonitor ao controlador do fabricante.

## Configuração

Variáveis de ambiente: `PORT` (5050), `HOST` (0.0.0.0), `LHM_URL`, `AGENT_INTERVAL_MS` (1000).

## Estrutura

```
server/index.mjs        servidor HTTP + SSE (/api/stream, /api/snapshot), sem dependências
server/agent.ps1        coletor de sensores (uma linha JSON por amostra)
src/components/ui/      card, gráficos SVG e o painel (system-bento.tsx)
```
