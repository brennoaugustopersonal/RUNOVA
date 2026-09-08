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
