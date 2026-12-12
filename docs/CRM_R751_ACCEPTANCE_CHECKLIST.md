# r7.5.1 — приемка и Go/No-go
Дата: 12.12.2026. Все пустые проверки PENDING; offline CI на 9364e781aecd3ab2f7f4623a96d486067f118f97 PASS, но не live evidence. Заполнять в PR с точным SHA, временем, средой и агрегатами. Не публиковать реальные номера/имена/токены/initData.

| ID | Проверка | Среда | Ожидается | Статус |
|---|---|---|---|---|
| A01 | Exact build, matching GAS/Pages, no VERSION | real / maintenance | r7.5.1, API r7 | PENDING |
| A02 | checkCRMLaunch before/after | real / maintenance | baseline counts, 2 staff/1 admin, consistency, webhook, no pending | PENDING |
| A03 | Fresh private copy + verifyCRMRecoveryCopy | real / maintenance | stateMatches/workbookMatches, 0 mismatches | PENDING |
| A04 | Private script property/deployment record | operator | independently confirmed, no secrets in PR | PENDING |
| A05 | Isolated recovery and replay | isolated | restored state + new event decoder, no real webhook | PENDING |
| A06 | Both phones read, menu/settings, owned scope | real / maintenance | staff not admin; no foreign details | PENDING |
| A07 | Maintenance denies mutations/contacts | real / maintenance | no journal growth from denied actions | PENDING |
| B01 | 2 actors x 10 assigned | synthetic/isolated | disjoint, no automatic contact | PENDING |
| B02 | Competing same revision, ownership, pause/transfer | synthetic/isolated | stale/forbidden, authoritative state | PENDING |
| B03 | Duplicate request ID + same/different payload | synthetic/isolated | replay exactly once/conflict | PENDING |
| B04 | Edit name, preferred name, main/WA/TG/MAX | synthetic/isolated | save/reload values; stable ID/owner/history | PENDING |
| B05 | Blank fallback, '-' disabled, invalid URI/number | synthetic/isolated | allowed only valid destination | PENDING |
| B06 | Duplicate current/historical address, foreign account | synthetic/isolated | reject, draft retained, no append | PENDING |
| B07 | Visit day correction, warmth/sort/search | synthetic/isolated | correct, reject future date | PENDING |
| B08 | Profile edit while previous grant exists | synthetic/isolated | grant/evidence cleared; old contact inaccessible | PENDING |
| B09 | Note, outcome, schedule, analytics, undo | synthetic/isolated | existing workflow unaffected; edit not KPI | PENDING |
| B10 | Import after edits and restore | synthetic/isolated | no duplicate and preserves amendments | PENDING |
| B11 | Cancel/stale/timeout/retry/reload/draft navigation | synthetic/isolated | no silent loss or duplicate writes | PENDING |
| B12 | Mobile 320/390, font sizes, dark/light | synthetic/browser + real phone | controls visible, readable, no overflow | PENDING |
| C01 | WA primary and alternate phone | owned test endpoints / device | opens correct dialog, no send | PENDING |
| C02 | TG number and username | owned test endpoints / device | correct target, no send | PENDING |
| C03 | MAX link / copy number fallback | owned test endpoints / device | correct profile or copied number, no send | PENDING |
| C04 | Call button | owned test endpoints / device | dialer correct number, cancel | PENDING |
| C05 | Reauth before external launch, revoke/paused/disabled | isolated | no launch with stale/invalid access | PENDING |
| D01 | measureCRMPerformance 3x | real / maintenance | native, no errors, compare baseline median | PENDING |
| D02 | Two-account overlapping requests, 20 reads/10 writes | isolated | no lost/duplicated writes, no plan overlap, record p95/BUSY | PENDING |
| D03 | 9000/10000 journal capacity, recovery compatibility | synthetic | warning/stop writes, readable, safe recovery | PENDING |
| E01 | Explicit GO from owner after gates | operator | logged, no P0/P1 | PENDING |
| E02 | Maintenance=false and actual first-shift readback | live / approved | counts consistent, real necessary edits only | PENDING |
| E03 | Final documentation and operational handoff | repo | precise evidence and limitations | PENDING |

NO-GO on inconsistent staff, mismatched builds, missing tested recovery, data loss/duplication, wrong external destination, bypassed permissions, unresolved P0/P1. No bulk permission or synthetic live outcome. All contact tests use explicit owned/authorized test profiles; do not generate fake consent. Record untested or unavailable as such. Actual 2582 unverified contacts remain internal preparation until individually supported authorization.
