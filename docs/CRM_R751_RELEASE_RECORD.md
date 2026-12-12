# r7.5.1 — журнал выпуска (заполняемый акт)
Статус: PENDING; не акт приемки. Последний документированный кандидат до version bump: 9364e781aecd3ab2f7f4623a96d486067f118f97; Python run 48957070666 PASS; GAS/Mini App run 48957070704 PASS. Последний наблюдавшийся runtime: r7.5.0, PILOT, maintenance=true. 

| Gate | SHA/build | Evidence | Verdict/date |
|---|---|---|---|
| RELEASE-01 review | pending | P0/P1/P2 + exact head CI | PENDING |
| RELEASE-02 manifest + recovery | pending | private backup/property reference, isolated drill, hashes | PENDING |
| RELEASE-03 coordinated publication | pending | existing GAS deployment & Pages build, read-only checks | PENDING |
| RELEASE-04 acceptance | pending | checklist A-D + real phone evidence | PENDING |
| RELEASE-05 GO and launch | pending | explicit decision, maintenance off, actual first-shift observations | PENDING |

## Manifest (no secrets)
GAS source SHA: pending; GAS build: target 1.2.0-r7.5.1; API: 1.2.0-r7; protocol: crm-demo-v1; UI build: target r7.5.1; existing Pages branch crm-miniapp-pages; URL https://dannymor94.github.io/tg_bot_masterskay/crm-v12/. Record SHA/hash for index.html, workspace.js, style.css, delight.js, old Pages SHA, old/new GAS deployment version in private record. Do not copy secret properties/IDs or personal data into repo.

## Actual state before and after
Previous operator baseline (not new measurement): 2583 contacts, 24 events, 2 staff/1 admin, staff consistency true, maintenance=true, activeWorkPermissions=0, reminders=false. New baseline, freeze time, counts, state recovery: pending.

## Risks, decisions, exceptions
- Native loader chosen; typed API rejected due to 67.2s. No SLA claim. No new cache or external hosting.
- Actual phone handoff, isolated restore, script property backup and simultaneous live-like HTTP remain gates.
- Existing unknown authorizations remain preparation-only, one positive seed not independently verified. No auto permissions/reminders/messages.
- Historical addresses reserved; manually corrected visit dates preserved on import; no automatic number reassignment. Older code cannot replay profile events: compatible rollback/forward fix.
- Original staff disappearance cause not proven; verify consistency, no blind re-repair.
- Approved exception list: none at planning time.
- Operator and release owner approvals: pending. 

## RELEASE-01 — промежуточное ревью 12.12.2026
Reviewed 62ead8007faf0e3a7107438685baef48da079ae8: exact CI 48957674519 + 48957674548 PASS (synthetic/Chromium). NO-GO: P1-01 positive seed bypass independently reproduced on synthetic data; P2-01 catalog return patch + browser regression pending exact-head CI. See CRM_R751_RELEASE01_REVIEW.md. RELEASE-02..05 unchanged; no live changes.

## Operational channel UX
fbf06d6 exact CI PASS: 48958783898 / 48958783931. P2-01 fixed and CI confirmed. P2-02 channel visibility/explanation patched in this commit; targeted mocked UI 21 PASS, new full CI pending. P1-01 and real deployment gates remain open. See CRM_R751_CHANNEL_VISIBILITY.md.

## RELEASE-01 follow-up
54bcedf Python/JS PASS, Chromium FAIL (48960008439). Fixed queued+unverified hint without weakening test. Added editor-only legacy hold and compatible replay test; targeted UI 22 / server 17 PASS in isolated JS. Full CI and operator hold/backup/restore pending. See CRM_R751_LEGACY_HOLD.md.

## Candidate preparation
Exact a62651d CI PASS: 48993749749 / 48993749785. P2-02 verified; P1-01 code mitigation and synthetic replay pass, real one-profile hold pending approved maintenance action. Versioned candidate r7.5.1 prepared with synchronized gate/cache, manifest test, explicit staff consistency precondition, old-build rejection tests. New exact-head CI pending. Compatible recovery uses same decoder under maintenance. No live restore, hold, merge or deployment. See CRM_R751_CANDIDATE_RUNBOOK.md.

## CONTACT-QUICK
User approved minimal amendment before rollout. Quick TG/MAX and scoped permission retention via contact_profile_v2; v1 replay unchanged. Targeted UI 29, existing backend 27, scoped 14 PASS. New CI and manifest pending; previous green candidate no longer used for publication. See CRM_R751_CONTACT_QUICK.md. No live changes.

## UX-COMFORT first batch
Approved targeted convenience changes after audit. UI context 33 targeted PASS, syntax/DOM check, new browser checks pending. No new server commands, production data changes or deployment. Prior green manifest superseded. See CRM_R751_UX_COMFORT.md.
