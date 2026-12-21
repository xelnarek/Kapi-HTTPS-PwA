# Testy reguł Firestore i Storage (Firebase Emulator Suite)

Ten katalog jest **celowo odizolowany** od głównego `package.json` aplikacji PWA, aby nie zwiększać zależności produkcyjnych.

## Uruchomienie lokalne (wymaga Java 17+)
```bash
cd tests/rules
npm install
npx firebase emulators:exec --project demo-kapikluska --config ../../firebase.json --only firestore,storage "node --test firestore.rules.test.mjs storage.rules.test.mjs"
```

## Zakres testów
- `firestore.rules.test.mjs` — 9 scenariuszy: brak autoryzacji / niezweryfikowany email, brak claimu `warehouse` / `enabled: false`, multi-device `active_users` (`{uid}__{installationId}`), walidacja enumów i pól audytu (`serverUpdatedAt`), niemutowalne logi audytu bez PII, `reopen` (`reason >= 8` + RBAC), RBAC `delete`, blokada self-lockout Admina, `retentionExpiresAt == null` dla otwartych wjazdów w Bramie.
- `storage.rules.test.mjs` — 2 scenariusze dla 3 prefiksów (`gate_photos`, `gate_dispatch_photos`, `atypical_photos`): blokada `list`/`update`/złego MIME/rozmiaru >5 MB oraz RBAC `delete` (`ADMIN`/`MANAGER`).
