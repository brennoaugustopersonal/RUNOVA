# AUDIT RUNOVA — Fase 3 (Relatório + remediação limitada)

## 0. Cabeçalho — ressalva Fase 1 (baseline)

- Baseline: `commit 71eeeb3`, `node v26.2.0`, `npm 11.11.0`.
- Fase 1: `typecheck` PASS exit 0; `lint` PASS exit 0; `test` 273 pass / 3 fail (`app.smoke.test.tsx` timeout 5s act render App + worker timeout `useRunHistory`); `build:only` TIMEOUT (1524 módulos, sem bundle em 300s).
- NÃO validado: GPS/BT com device real, E2E offline, instalabilidade iOS/Android, bundle prod.
- Escopo Fase 3: lane única, escrita restrita. Novo arquivo permitido apenas em `docs/`. Remediação só ALLOWLIST (borda, 1–5 linhas cada + teste onde fizer sentido). BLOCKLIST só documentada, NÃO codada.

## 1. Critical / High (10)

### C1 — Import sem validação/sanitização
- `src/services/storageService.ts:200` (`importRuns`) + `src/components/SettingsModal.tsx:116` (`JSON.parse` → `onImport` sem checar forma).
- Severidade: Critical.
- Impacto: JSON arbitrário entra no `localStorage` e na UI (tipos quebrados, `NaN`/datas inválidas, crash em sort/render, XSS via `locationLabel` se renderizado sem escape).
- Recomendação: sanitizar via `validateRunData` + guard `id`/`date`. **Corrigido na allowlist (a).**

### C2 — BT disconnect clobber
- `src/App.tsx:313` (`bluetoothHrService.onDisconnect = …`) vs `src/hooks/useActiveRun.ts:357` (`onDisconnect` do hook).
- Severidade: Critical.
- Impacto: App sobrescreve o handler do hook; `runState.bluetoothHrConnected` nunca limpa em queda espontânea → UI mente “conectado”, FC congela em valor antigo.
- Recomendação: remover clobber, fonte única = estado do hook. **Corrigido na allowlist (b).**

### H1 — Zero-run sem gate
- `src/services/storageService.ts:141` (`saveRun`) / `src/hooks/useRunHistory.ts:41` (`addRun`).
- Severidade: High.
- Impacto: finalizar com 0 km / 0 s polui histórico, zera médias, quebra stats/badges/PRs.
- Recomendação: guard zero-run em `saveRun`/`saveRunWithResult`; manter `ConfirmDialog` p/ curtas. **Corrigido na allowlist (e).**

### H2 — Weather stale-key cross-location
- `src/services/weatherService.ts:150` (current), `:206` (forecast), `:251` (AQI) — fallback `return cache.data` sem checar `key`.
- Severidade: High.
- Impacto: falha de rede em cidade B devolve clima de cidade A (dado errado p/ score/advice).
- Recomendação: `return cache.key===key ? data : null` nos 3 pontos. **Corrigido na allowlist (c).**

### H3 — Splits 0s multi-km
- `src/services/runEngine.ts:82` (`computeSplits`: `Math.max(0, newElapsed-acc)`; 1º km leva tudo, demais 0s).
- Severidade: High.
- Impacto: salto multi-km (multiplier 10x, jump GPS) gera splits `0s` com pace absurdo, contamina `isBest`/tabela.
- Recomendação: distribuir proporcional ou clamp mínimo + TODO. **Corrigido na allowlist (g).** Não mexer em `tickGpsRun`/`processGpsUpdate` além do guard (blocklist).

### H4 — GPX escape/throw
- `src/utils/download.ts:46` (`new Date(startedAt).toISOString()` throw + `${name}` sem escape).
- Severidade: High.
- Impacto: data inválida quebra export; `name` com `<>&'"` gera XML inválido/quebrado no Strava/Garmin.
- Recomendação: `escapeXml` + guard `isNaN(Date)`. **Corrigido na allowlist (d).**

### H5 — PWA PNGs ausentes
- `vite.config.ts:42` + `public/icons/` (só `icon-192.svg`/`icon-512.svg`, sem PNG 192/512 maskable).
- Severidade: High.
- Impacto: instalabilidade Android/iOS degradada (splash/ícone ausente, `manifest` sem `image/png`).
- Recomendação: gerar PNGs 192/512 + maskable e declarar no manifest. **Blocklist — só documentado.**

### H6 — CSP permissiva + Leaflet hardening
- `index.html:34` (CSP com `unsafe-inline`/`wasm-unsafe-eval`, `img-src` amplo) + `src/components/RouteMapInner.tsx:2` (`leaflet@1.9.4`, CVE-2025-69993 won't fix).
- Severidade: High.
- Impacto: XSS facilitado; Leaflet sem hardening (popups com HTML).
- Recomendação: CSP prod estrita (nonce/hash, sem `unsafe-inline`), sanitizar popups Leaflet, planejar migração de mapa. **Blocklist — só documentado.**

### H7 — a11y trap/inert/dialog + ResumeRunBanner
- `src/hooks/useModalA11y.ts` (trap sem `inert` no fundo) + `src/App.tsx:191` (`ResumeRunBanner` sem `role=alert`/confirm).
- Severidade: High.
- Impacto: leitor de tela navega p/ fundo; banner de resume sem anúncio/confirmação → ação destrutiva (`discard`) sem `alertdialog`.
- Recomendação: `inert` + focus-trap rewrite, `role=dialog/alertdialog`, banner com `role=alert` + confirm. **Blocklist — só documentado.**

### H8 — Nominatim sem debounce/rate-limit
- `src/services/weatherService.ts:343` (`reverseGeocode`, ToS OSM ≤1 req/s, cache 50 sem fila).
- Severidade: High.
- Impacto: rajada de chamadas → 429/ban, `enrichment` em `useRunHistory:92` dispara sem throttle.
- Recomendação: debounce + fila 1 req/s + TTL maior. **Blocklist — só documentado.**

## 2. Medium (curta)

- `src/services/storageService.ts:131` IDs `Math.random` — colisão/teoria previsível. Feito: `crypto.randomUUID()` + fallback. Allowlist (f).
- Sem `schema-version`/migração (`STORAGE_KEY …_v1`, `ACTIVE_RUN_KEY`, sem version check) — dado antigo quebra `loadActiveRunSnapshot` silenciosamente. Recomendação futura: `schemaVersion` + migrate.
- Snapshot throttle: `useActiveRun.ts:20` (`SNAPSHOT_INTERVAL_MS 5000`, sem throttle em GPS burst) — I/O excessivo. Recomendação: throttle + write só em delta relevante.
- `src/App.tsx:307` `navigate(-1)` deep-link — entrada direta em `/run/:id` volta p/ fora do app. Recomendação: fallback `navigate('/history')` se `history.length<=1`.
- Alvos <44px / `select-none` global / `reduced-motion` / GPS spam: `BottomNav`/`ActiveRunView` botões pequenos, `App.tsx:394` + `index.html:52` `select-none` quebra a11y, sem `prefers-reduced-motion`, `watchPosition` sem backoff. Recomendação: min 44px, escopo `select-none`, media-query motion, backoff GPS.

## Apêndice — FP-nota (falso-positivo / intencional, sem ação)

- CSV `join('\r\n')` (`download.ts:35`) — já ok p/ Excel pt-BR; não é bug.
- Karvonen bucket (`physioEstimation`) — buckets intencionais, não “erro de zona”.
- `speak`/voz — best-effort, sem promise leak relevante.
- Filename UTC (`toISOString().slice(0,10)`) — intencional p/ backup.
- PR tolerância — margem proposital p/ ruído GPS.
- Badge streak nomes — rótulos produto, não inconsistência.
- Swipe (`App.tsx:346`) — gate horizontal intencional p/ não roubar scroll.
- Shortcuts icons (`vite.config.ts:29`) — herdam ícones do manifest, ok.
- Screenshots — ausentes por opção (sem store listing nesta fase).
- `orientation: portrait` — intencional; WCAG 1.3.4 permite quando essencial ao layout mobile-first.
- Tailwind v3 pin — não migrar p/ v4 nesta fase (breaking de tokens/build).
- RR v7 flags + `prompt` vs `autoUpdate` — manter `prompt` (controle do usuário sobre refresh).

## 3. Remediação aplicada (allowlist, borda)

- a) `storageService:217` `importRuns` sanitiza via `validateRunData` + guard `id`/`date`.
- b) `App:284` remove clobber `:313`, `bluetoothConnected = runState?.bluetoothHrConnected ?? false`.
- c) `weatherService:150,206,251` `cache.key===key ? data : null` (3 pontos).
- d) `download.ts:46` `escapeXml` + guard `isNaN(Date)`, `safeName` nos 2 `<name>`.
- e) `storageService:139,157,173` `isZeroRun` (blank-zero dist/dur/moving) em `saveRun` + `saveRunWithResult` (`error:'zero_run'`); `ConfirmDialog` mantido.
- f) `storageService:129` `newRunId()` = `crypto.randomUUID()` + fallback legado.
- g) `runEngine:80` splits proporcional `perKm=total/pending` + `Math.max(1,…)` + TODO resto.
- Teste ajustado: `storageService.test.js:80` aceita UUID ou legado (exigido por f).

## 4. Verificação

| comando | exit | resultado |
|---|---|---|
| `npm run typecheck` | 0 | PASS |
| `npm run lint` | 0 | PASS |
| `npx vitest run src/tests/storageService.test.js src/tests/runSimulator.test.js src/tests/weatherService.test.js src/tests/useRunHistory.test.js` | 0 | 122 pass (4 arquivos) |
| `build:only` / suite cheia | — | não rodado (owner: orchestrator; baseline já TIMEOUT 300s / 3 fail conhecidos) |

Batch Oracle #3 (sem re-review): `typecheck` 0 PASS; `lint` 0 PASS; focados 4 arqs 122 pass; suite cheia `npx vitest run` 0 — 285 pass (14 arquivos, baseline 273/3 superado); `npm run build:only` 0 — 1524 módulos, built 10.9s. Sem waiver (verde real, owner orchestrator).

Ajustes pós-falha: `isZeroRun` inicial (normalizado) quebrava `storageService.test.js:99` (caso `-5`/`'abc'`); refinado p/ blank-zero cru. Regex ID atualizada p/ UUID (sem isso, 2 fail).

Decisão batch Oracle #3: `isZeroRun` voltou a gate normalizado (`toNonNegative<=0` dist/dur/moving) — teste `:99` agora espera drop (`length 0`); `useRunHistory` early-return em `error==='zero_run'` sem `setRuns` fantasma nem `storageError` de quota; `importRuns` com `if(!byId.has(id))` + filtro mínimo de splits (limitação: validação é sintática, não semântica de ritmo — pace absurdo herdado passa, UI deve tolerar via `isPaceReliable`); `downloadGpx` com `String(name)` antes de `escapeXml`.

Nota git-local: `.gitignore` mantém `.slim/deepwork/` por exigência deepwork (estado git-local porém OpenCode-readable) — NÃO reverter.

## 5. Blocklist — ficou só documentado (NÃO codado)

Gerar PNGs; mudar SW `CacheFirst`/`NetworkFirst`/TTL; CSP prod; `inert`/focus-trap rewrite; debounce Nominatim + fila; inversão polyline; RR/mapa nav; Tailwind/Leaflet upgrade; mudanças `tickGpsRun`/`processGpsUpdate` além do guard splits.

---

# AUDIT RUNOVA — Fase 4 (performance, segurança e instalabilidade)

Data: 2026-12-05. Baseline local: Windows, Node v24.22.2, commit `7d5717c`.

## Achados tratados

1. **Sincronização de rota O(n) por fix de GPS — alta.** `RouteMapInner` reprocessava todos os pontos com `setLatLngs` e recriava `LatLngBounds` a cada atualização. Em corridas longas isso degenera para custo quadrático acumulado e consome CPU/bateria durante a tela ativa. Corrigido para sincronização incremental append-only, com rebuild completo quando compressão/substituição quebra o invariante.
2. **Nominatim sem rate-limit — alta.** Rajadas de geocodificação reversa podiam violar a política de 1 req/s do OSM e gerar 429/ban. Corrigido com agendamento mínimo de 1,1 s entre inícios de requisição e deduplicação de chamadas simultâneas para a mesma coordenada.
3. **Superfície de dependências vulneráveis — alta.** Baseline `npm audit`: 26 achados totais; `npm audit --omit=dev`: 15 achados (1 critical, 7 high). `npm audit fix` + movimento de `vite-plugin-pwa` para `devDependencies` reduziram para 4 moderate dev-only e 0 em produção.
4. **Instalabilidade PWA degradada — alta.** Manifest usava apenas SVG e `apple-touch-icon` também era SVG. Gerados PNG 192/512 com `purpose: "any maskable"`; mesma imagem usada nos dois papéis porque o desenho já respeita a safe zone, evitando duplicar bytes no precache.
5. **Deep-link de detalhes podia sair do app — média.** Fechar `/run/:id` aberto diretamente chamava `navigate(-1)` e podia devolver o usuário ao histórico externo do navegador. Agora a entrada inicial cai em `/history`.

## Antes vs. depois

| Métrica | Antes | Depois | Delta |
|---|---:|---:|---:|
| Testes | 285 pass / 14 arquivos | 290 pass / 15 arquivos | +5 testes de regressão |
| `npm audit` total | 26 (1 critical, 9 high) | 4 moderate dev-only | -85% achados; critical/high zerados |
| `npm audit --omit=dev` | 15 (1 critical, 7 high) | 0 | superfície de produção zerada |
| Sincronização cumulativa de 3.000 pontos da polyline | 78,93 ms | 0,74 ms | **106,7x mais rápida** |
| Cálculo cumulativo de bounds de 3.000 pontos | 79,72 ms | 0,23 ms | **346,6x mais rápido** |
| `npm test` | 285 pass; 2,49 s internos | 290 pass; 1,64 s internos | suite ampliada e mais rápida neste ambiente |
| Build Vite | 2,89 s internos | 2,70 s internos | dentro de variação de máquina |
| Precache PWA | 550,35 KiB | 602,97 KiB | +52,62 KiB por PNGs necessários à instalabilidade |
| `dist` total | 590.812 bytes | 644.894 bytes | +9,1%, mesmo motivo |

Benchmark reproduzível: `node scripts/benchmark-route-polyline.mjs`. Ele compara a estratégia legada (`setLatLngs`/bounds completos) com a estratégia incremental no mesmo processo e ambiente.

## Verificação executada

| Comando | Resultado |
|---|---|
| `npm run typecheck` | PASS |
| `npm run lint` | PASS |
| `npm test` | PASS — 290/290 em 15 arquivos |
| `npm run verify` | PASS exit 0 |
| `npm run build:only` | PASS exit 0 |
| `node scripts/benchmark-route-polyline.mjs` | ratios polyline 106,7x; bounds 346,6x |
| `npm audit --omit=dev` | 0 vulnerabilities |

## Pontos de atenção residuais

- Restam 4 moderate dev-only em `glob`/`minimatch` via `workbox-build`; não aplicar `npm audit fix --force`, porque ele rebaixa `vite-plugin-pwa` para 1.1.0 com quebra. Aguardar release compatível do Workbox/plugin.
- GPS, Bluetooth e instalabilidade real em Android/iOS exigem dispositivo físico; esta fase validou build, testes e assets, não hardware.
- CSP estrita e `inert`/focus-trap continuam como endurecimento recomendado, mas exigem validação visual/E2E mais ampla.

---

# AUDIT RUNOVA — Fase 5 (correção de GPS parado, CSP e modais)

Data: 2026-12-05. Esta fase responde ao bug crítico observado em uso real: mesmo parado o app contabilizava deslocamento, e tempo/deslocamento não batiam.

## O que mudou

1. **Filtro estrutural de GPS.** `processGpsUpdate` deixou de tratar cada fix ruidoso como deslocamento. Agora uma janela curta de fixes passa por mediana e regressão de movimento; deslocamento só entra quando há evidência sustentada e plausível. Ruído estacionário apenas reancora a posição, sem somar distância.
2. **Tempo em movimento alinhado à distância.** `tickGpsRun` não adiciona tempo em movimento isoladamente. Distância e tempo nascem do mesmo segmento aceito; ao parar, a cauda real ainda não confirmada é fechada sem incorporar a pausa.
3. **Reancoragem após parada/perda de sinal.** O primeiro fix após parada longa ou perda de sinal reancora a posição e nunca vira distância retroativa.
4. **CSP de produção endurecida.** `script-src` passou a `'self'`; o build de produção não contém scripts inline e continuou funcionando.
5. **Isolamento real de modais.** Modais agora usam pilha, `inert`/`aria-hidden` no fundo, foco contido, restauração de foco e bloqueio de scroll com contagem de referência. Escape fecha apenas o modal superior, inclusive com modais aninhados.

## Antes vs. depois

|| Métrica | Antes | Depois |
|---|---:|---:|
| Jitter estacionário simulado por 900 s (`speed=null`) | 5,0006 km fantasmas | 0 km |
| Pausa GPS seguida de retomada | pausa entrava retroativamente no tempo em movimento | pausa excluída; distância/tempo no mesmo segmento |
| Testes | 290 pass / 15 arquivos | 297 pass / 16 arquivos |
| CSP `script-src` | `'unsafe-inline'` permitido | somente `'self'` |
| Modal aninhado | Escape/render simultâneo podiam deixar fundo inerte | pilha + refcount restauram corretamente |
| `npm audit --omit=dev` | 15 (1 critical, 7 high) na baseline original | 0 |
| Build Vite | 2,89 s na baseline original | 2,60 s |
| Precache PWA | 550,35 KiB na baseline original | 605,96 KiB |
| `dist` total | 590.812 bytes na baseline original | 647.960 bytes |

## Verificação executada

|| Comando/verificação | Resultado |
|---|---|
| `npm run verify` | PASS — typecheck, lint, testes e build |
| `npm test` | PASS — 297/297 em 16 arquivos |
| `npm run build:only` | PASS — 1525 módulos; build em 2,60 s |
| E2E produção Windows/Chrome | PASS — CSP sem erro, console vazio, service worker ativo, corrida Demo pausa/retoma/finaliza |
| E2E modais | PASS — fundo inerte, Escape fecha só o topo, foco retorna, desmontagem simultânea restaura página |
| E2E GPS estacionário emulado | PASS — 21 fixes com jitter, precisão 10 m e `speed:null`: `0,00 km` e `00:00` em movimento; resumo final `0,00 km`, total `00:42` |

## Pontos de atenção residuais

- A validação estacionária foi feita com geolocalização controlada injetada no navegador; não substitui teste físico.
- Validar em celular real: ficar parado 30–60 s, caminhar/correr, pausar/retomar ao ar livre e, opcionalmente, Bluetooth/FC.
- Restam 4 moderate dev-only em `glob`/`minimatch` via `workbox-build`; não aplicar `--force` porque rebaixaria `vite-plugin-pwa` para versão incompatível.

---

# AUDIT RUNOVA — Fase 6 (mobile/iPhone 11 e LCP)

Data: 2026-12-05. Escopo: auditoria visual mobile em viewport de iPhone 11 (`414×896` lógico) e teste controlado de LCP inspirado no fluxo Modern Web Guidance/Chrome DevTools, antes de qualquer deploy.

## O que mudou

1. **App shell estático no HTML.** A primeira pintura útil passou a existir antes do download/execução do bundle React: marca, título e skeleton do painel principal aparecem imediatamente.
2. **CSS crítico incorporado ao HTML de produção.** O CSS principal deixa de exigir uma requisição render-blocking separada; `scripts/inline-critical-css.mjs` transforma o link do build Vite em `<style>` no `dist/index.html`.
3. **Fonte de marca auto-hospedada e adiada.** Plus Jakarta Sans deixou o Google Fonts, foi incluída com licença OFL e passa a carregar depois da renderização inicial com fallback do sistema, evitando terceiro domínio no caminho crítico.
4. **Ação principal da corrida fixa e segura no mobile.** Pausar/finalizar ficam sempre visíveis na corrida ativa, com `safe-area-inset` e sem depender de rolagem em telas mais curtas.
5. **Anel de progresso responsivo por altura.** O anel usa `min(74vw,270px,34dvh)` para não expulsar os cartões de métricas em viewport real de navegador mobile.
6. **Sliders com área de toque real.** Inputs `range` passaram a ter 32px de área vertical mantendo trilha visual fina.

## Antes vs. depois

Mesmo ambiente controlado: emulação mobile `414×896`, CPU 4x, rede 300 ms RTT/200 KB/s down/93,75 KB/s up, cache desabilitado e service worker ignorado. Mediana de 5 cargas frias.

| Métrica | Antes | Depois |
|---|---:|---:|
| LCP móvel | 1.628 ms | 424 ms (**3,8x mais rápido; -74%**) |
| DOMContentLoaded | 1.268 ms | 1.209 ms |
| Load | 1.269 ms | 1.210 ms |
| CLS | 0 | 0 |
| Recursos na carga inicial | 15 | 14 |
| Bytes transferidos nos recursos medidos | 118.824 | 139.116 (+20.292, principalmente fonte local adiada) |
| Bytes decodificados | 342.959 | 332.416 |
| Overflow horizontal em 414px | não detectado | não detectado |
| Botões menores que 44px nas telas auditadas | não detectado | não detectado |

Experimentos descartados por não superarem o baseline com clareza: `font-display: optional` (LCP mediano 936 ms vs. 904 ms com shell+css externo) e preload separado do CSS adiado (duplicou transferência e competiu com JavaScript crítico). A versão mantida é shell estático + CSS inline.

## Verificação executada

| Comando/verificação | Resultado |
|---|---|
| `npm run verify` | PASS — typecheck, lint, 297/297 testes e build |
| `npm run benchmark:mobile-lcp` | PASS — mediana LCP 424 ms; relatório em `mobile-lcp.json` |
| Auditoria visual `414×896` | PASS — home, setup, corrida ativa, pausa, confirmação e settings |
| Auditoria visual `414×720` | PASS — ações de corrida continuam visíveis sem rolagem |
| Sliders em settings | PASS visual — polegar alinhado e área de toque ampliada |

Benchmark reproduzível: subir o build com `npm run preview -- --host 127.0.0.1 --port 3000` e executar `npm run benchmark:mobile-lcp` com Chrome/CDP disponível em `localhost:29229` (ou `MOBILE_LCP_CDP_URL`).

## Pontos de atenção residuais

- O CSS original continua presente no precache do service worker mesmo após ser inline no HTML; há duplicação offline pequena (~38 KiB não comprimidos) porque o SW é gerado antes do pós-processamento. Não afeta o LCP medido, mas pode ser eliminado em uma otimização futura do pipeline.
- Medição usa emulação CDP no Windows/Chrome, não um iPhone 11 físico/Safari. Validar no aparelho real antes/depois do deploy.
- GPS e Bluetooth continuam exigindo hardware real.
