# Konfiguracja produkcyjna Firebase — KapiKluska WMS

Aplikacja domyślnie uruchamia się w trybie **MOCK** bez konfiguracji `.env`. Poniższa procedura uruchamia środowisko produkcyjne w regionie UE.

## 1. Projekt Firebase (UE) i Web App
1. Utwórz projekt w konsoli Firebase (plan **Blaze** jest wymagany dla Firestore TTL, Cloud Functions oraz operacji automatyzacji Storage).
2. Utwórz bazę Firestore w regionie **`eur3`** (Europa multi-region) oraz Storage / Functions w **`europe-west1`**.
3. Włącz **Authentication → Sign-in method → Google**.
4. Dodaj domenę produkcyjną w **Authentication → Settings → Authorized domains**.
   - **Uwaga o `authDomain` vs `X-Frame-Options`:** `firebase.json` celowo nie ustawia globalnego `X-Frame-Options: DENY` ani `frame-ancestors 'none'`, aby nie blokować wewnętrznych ramek `/__/auth/*`. Na produkcji zalecamy domyślny `authDomain` w formacie `*.firebaseapp.com`; jeśli używasz własnej domeny lub zewnętrznego reverse-proxy z `X-Frame-Options: DENY`, wyłącz ten nagłówek dla `/__/auth/**`.
5. Utwórz Web App i uzupełnij zmienne `VITE_FIREBASE_*` w środowisku CI/hostingu (nigdy nie commituj pliku `.env` z kluczami).

## 2. App Check (reCAPTCHA Enterprise)
1. W Google Cloud / Firebase Console włącz **App Check** dla Web App (reCAPTCHA Enterprise).
2. Zapisz klucz witryny jako `VITE_RECAPTCHA_SITE_KEY`.
3. Najpierw obserwuj metryki w trybie monitorowania, potem włącz **Enforcement** dla Firestore, Storage i Auth.

## 3. Bootstrap pierwszego Administratora
W konsoli Firestore utwórz **dwa dokumenty** dla własnego `UID` z Authentication:

1. `authorized_users/{UID}`:
```json
{
  "uid": "{UID}",
  "displayName": "Imię i nazwisko",
  "role": "ADMIN",
  "enabled": true,
  "updatedAt": 1700000000000,
  "updatedByUid": "{UID}",
  "serverUpdatedAt": "<Timestamp teraz>",
  "schemaVersion": 1
}
```
2. `gate_user_roles/{UID}`:
```json
{
  "uid": "{UID}",
  "role": "ADMIN",
  "enabled": true,
  "updatedAt": 1700000000000,
  "updatedByUid": "{UID}",
  "serverUpdatedAt": "<Timestamp teraz>",
  "schemaVersion": 1
}
```
3. **Custom Claims (wymagane dla `storage.rules` i nazwanych baz Firestore):**
   Nadaj przez Admin SDK (skrypt lokalny/backend, nigdy z przeglądarki):
```js
await admin.auth().setCustomUserClaims(uid, {
  warehouse: true,
  role: 'ADMIN',
});
```
Po nadaniu claimów użytkownik musi się wylogować i zalogować ponownie (albo wywołać `getIdToken(true)`).

## 4. Odebranie dostępu (zwolnienie operatora)
1. W ekranie **06 Zespół i log** Administrator ustawia `enabled: false` (zapis atomowy `writeBatch` w `gate_user_roles` i `authorized_users`).
2. Na backendzie / w konsoli wywołaj dodatkowo `admin.auth().revokeRefreshTokens(uid)` oraz usuń claim `warehouse`, aby unieważnić istniejące sesje natychmiast (reguły klienta nie mają `count()` ani dostępu do `revokeRefreshTokens`).

## 5. RODO: Firestore TTL i bezpieczne usuwanie zdjęć w Storage
> **Ważne (plan Blaze):** Polityki **Firestore TTL** oraz **Cloud Functions** wymagają projektu na planie **Firebase Blaze**.

1. **Firestore TTL:** Włącz politykę TTL na polu **`retentionExpiresAt`** (wyłącznie natywny **Timestamp**, nigdy liczba ms ani string!) dla kolekcji:
   - `gate_drivers` (dla otwartych wjazdów pole ma wartość `null`, więc TTL ich nie usuwa!),
   - `gate_photos`.
2. **Storage (NIE używaj ślepego `Age > 90 dni`!):** Zwykła reguła GCS Lifecycle oparta o wiek pliku od uploadu skasuje zdjęcia nawet z **otwartych reklamacji i szkód**. Zamiast tego zastosuj jedno z bezpiecznych podejść:
   - **Zalecane — Cloud Function `onDocumentDeleted`** dla `gate_photos/{photoId}`: po usunięciu dokumentu (ręcznym lub przez TTL) zwaliduj `storagePath` ścisłym regexem `^(gate_photos|gate_dispatch_photos|atypical_photos)/[A-Za-z0-9_-]{1,128}/[A-Za-z0-9_-]{1,128}\.jpg$`, usuń obiekt z bucketu i zignoruj błąd `storage/object-not-found`.
   - **Alternatywa — GCS Lifecycle na `customTime`**: ustawiaj metadane `customTime` obiektu w Storage dopiero po formalnym zamknięciu sprawy/reklamacji i usuwaj obiekty względem `daysSinceCustomTime`.

## 6. Testowanie reguł w Firebase Emulator Suite
Aby nie obciążać `package.json` produkcyjnej aplikacji, uruchamiaj emulator globalnie lub z katalogu tymczasowego:
```bash
npx --yes firebase-tools emulators:start --only auth,firestore,storage
```
Zweryfikuj w emulatorze co najmniej:
- odmowę odczytu `gate_drivers` i `gate_dispatch_reopen_history` dla roli `WAREHOUSE`,
- odmowę `delete` na `packages`, `atypical_records`, `gate_deliveries`, `gate_units`, `gate_photos` dla ról `WAREHOUSE` i `OFFICE`,
- odmowę `create`/`update` na `gate_drivers` gdy otwarty wjazd (`status != 'WYJECHAL'`) ma `retentionExpiresAt != null`,
- odmowę zmiany `storagePath` lub skrócenia `retentionExpiresAt` w `gate_photos`,
- odmowę modyfikacji/usunięcia (`update`/`delete`) i pól PII w `audit_logs`, `gate_audit`, `gate_dispatch_reopen_history`,
- w `storage.rules`: `list: false`, `update: false`, `delete` tylko dla claimu `role` w `['ADMIN','MANAGER']`.

## 7. Deploy i mostek Zebra LAN
```bash
npm run verify
firebase deploy --only firestore:rules,firestore:indexes,storage,hosting
```
- **Mostek Zebra LAN (`http://`):** Hosting produkcyjny działa po HTTPS i celowo nie dodaje `http://*` do `Content-Security-Policy`. Przeglądarki blokują Mixed Content (`https://` → `http://192.168.x.x`). W produkcji używaj mostka po HTTPS (lokalny CA / tunel) lub trybu pobierania plików `.zpl` / podglądu etykiet.
- **Ikony PNG PWA:** Pliki `public/apple-touch-icon.png` (180×180), `public/pwa-192.png` (192×192), `public/pwa-512.png` (512×512) i `public/pwa-maskable-512.png` (512×512, bezpieczny margines ~80% na tle `#0B0E12`) są już dołączone do repozytorium.

## 8. Szablony Cloud Functions i migracja z v10 Android
- **Szablony backendowe (dokumentacja):** katalog `docs/functions-templates/` zawiera `index.ts` (`cleanupDeletedPhoto`, `setUserRoleAndClaims`, `ocrLabelProxy`), osobny `tsconfig.json`, `package.json.example` oraz architekturę workera `imapBookingIngest.md`.
- **Testy emulatora reguł:** katalog `tests/rules/` zawiera gotowe testy (`firestore.rules.test.mjs`, `storage.rules.test.mjs`) oraz instrukcję uruchomienia w `tests/rules/README.md`.
- **Migracja z v10 Android:**
  1. Wyeksportuj kopię JSON ze starszej wersji aplikacji (tylko `packages` i `atypical_records` — bez haseł, tokenów i kolejki sync).
  2. W nowej wersji wejdź w **RAPORT → Import JSON**, sprawdź podgląd nowych i duplikatów (tryb domyślny: *Scal*).
  3. Dla obecności multi-device / Dual App każdy profil przeglądarki generuje własny `installationId`, zapisując osobny dokument `active_users/{uid}__{installationId}` (wylogowanie usuwa wyłącznie bieżące urządzenie).
  4. Stare nazwy ramp `R1..R6` są automatycznie normalizowane do kanonicznych `R-01..R-06`.
