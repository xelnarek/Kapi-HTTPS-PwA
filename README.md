# KapiKluska WMS

Offline-first HTTPS PWA do obsługi dwóch działów magazynowych: **Paczki (w tym rejestr T1/MRN)** oraz **Global (Gate CFS)**.

## Działy aplikacji
- **Paczki:** `SKANUJ` (AWB, kamera, sektory, multi), `BUFOR` (wklejanie / CSV / XLSX, trwały szkic Dexie), `T1/MRN` (izolowany rejestr zgłoszeń celnych), `BAZA` (filtry, masowy sektor, podgląd etykiety, CSV), `RAPORT` (wykresy, eksport XLSX/CSV/JSON, wydruk A4).
- **Global (Gate CFS):** `01 Pulpit`, `02 Dostawy` (paletyzacja, raport wywozowy), `03 Wydania` (przypisanie palet, plomba, blokada duplikatów, reopen), `04 Stany` (blokady, szkody, druk), `05 Brama` (wjazd/wyjazd, RODO bez PII w logu), `06 Kartoteka` (zdjęcia, kompresja, retencja), `06 Zespół i log` (role, 3-strumieniowy log operacji, diagnostyka) oraz panel mostka **Zebra ZPL/LAN**.

## Tryb MOCK vs LIVE
- **Domyślnie `MOCK` (zero `.env`):** aplikacja startuje lokalnie na `MockAdapter` + Dexie (`IndexedDB`, schemat `v4`) z danymi podglądu i przełącznikiem roli testowej.
- **Tryb `LIVE` (Firebase):** aktywuje się automatycznie po ustawieniu zmiennych `VITE_FIREBASE_*` (lista w `.env.example`, procedura w `docs/FIREBASE_SETUP.md`).

## Skrypty npm
- `npm run dev` — serwer deweloperski Vite (`localhost:3000`).
- `npm run typecheck` — kontrola typów TypeScript (`tsc --noEmit`).
- `npm run test` — testy jednostkowe (`tsx --test src/utils/*.test.ts`).
- `npm run build` — build produkcyjny i Service Worker PWA do `dist/`.
- `npm run verify` — pełny zestaw: `typecheck` + `test` + `build`.

## Struktura katalogów
- `src/config/` — stałe, zmienne środowiskowe, konfiguracja Firebase, role PL.
- `src/db/` — baza Dexie (`kapiDb.ts`, migracje `v1–v4`) oraz dane startowe mock.
- `src/sync/` — silnik kolejki offline (`SyncEngine`), konflikty `serverUpdatedAt`, bufor sierot.
- `src/services/` — adaptery `MockAdapter`/`FirebaseAdapter`, helpery Gate/T1/Zebra/zdjęć.
- `src/features/` — ekrany działów `auth`, `packages`, `global`, `zebra`.
- `src/components/` — wspólna powłoka (`AppShell`, `TopBar`, `BottomBar`, `ErrorBoundary`, `ConflictDialog`, `DeadLetterDialog`, `GlobalOverlays`, `VoiceSettingsModal`).
- `tests/rules/` — odizolowane testy reguł Firestore i Storage dla Firebase Emulator Suite.
- `docs/FIREBASE_SETUP.md` — lista kroków dla środowiska produkcyjnego, emulatora reguł i migracji z v10 Android.
- `docs/functions-templates/` — szablony Cloud Functions (`cleanupDeletedPhoto`, `setUserRoleAndClaims`, `ocrLabelProxy`) oraz specyfikacja workera `imapBookingIngest.md` (tylko dokumentacja).

## Backup na GitHub
Repozytorium ma skonfigurowany `.gitignore` (pomija `.env*` poza `.env.example`, `dist/`, `node_modules/`, `.firebase/` oraz artefakty testowe). Przed wypchnięciem zmian uruchom `npm run verify`.
