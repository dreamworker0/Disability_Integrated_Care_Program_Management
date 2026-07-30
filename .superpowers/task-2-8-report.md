# Integrated care vehicle-remnant cleanup

- Public identity now uses `장애인 통합돌봄`, `disability-integrated-care.web.app`, and the integrated-care push tag.
- PWA screenshots were regenerated from the anonymous production landing and visually checked.
- Vehicle-only E2E, recovery/stat scripts, and TMAP assets were removed.
- Dashboard cache schema v2 uses activity records/minutes and no longer reads vehicle reservation/favorite data.
- Legacy vehicle notification types are normalized to `기타 알림`.

Node 22 verification:

- identity: 2 tests passed
- frontend cache targets: 8 tests passed
- Functions: 38 tests passed
- Functions build: passed
- frontend type-check: passed
- `git diff --check`: passed

No deployment or Firestore mutation was performed.
