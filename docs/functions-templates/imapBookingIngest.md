# Architektura importu bookingów z poczty IMAP (`imapBookingIngest`)

Zewnętrzny worker (np. cron na Cloud Run / Docker / małym VPS) może pobierać wiadomości e-mail z awizacjami/bookingami bez narażania przeglądarki PWA na przechowywanie haseł IMAP.

## Zasady bezpieczeństwa (twarde)
1. **Zero haseł IMAP w kliencie PWA** — dane logowania trzymaj wyłącznie w Secret Manager (np. GCP Secret Manager) po stronie workera.
2. **Wyłącznie propozycje do bufora / slotów** — worker zapisuje rekordy tylko jako propozycje (np. `status: 'PROPOSAL'` w buforze awizacji / slotów 2h) do zatwierdzenia przez operatora Biura.
3. **Zero automatycznego zamykania dostaw i wydań** — parser maila nie może zmieniać statusów `RAPORT_100`, `WYDANIE_TIR`, `ARCHIWUM` ani `WYJECHAL`.
4. **Sanityzacja i brak PII w logu audytu** — do `gate_audit` trafia wyłącznie skrót akcji (`BOOKING_PROPOSAL_CREATED`) i ID referencyjne, bez treści e-maila i adresów nadawców.
5. **Deduplikacja** — identyfikator wiadomości (`Message-ID` + `bookingRef`) zapewnia idempotentność przy ponownym skanowaniu skrzynki.

## Sugerowany przepływ
1. Scheduler uruchamia worker co 5–15 min.
2. Worker łączy się przez IMAP TLS (`READ-ONLY`), filtruje wiadomości z tematem awizacji.
3. Ekstrahuje numer bookingu, referencję, planowaną datę/slot 2h, liczbę palet i opcjonalny kod ADR UN.
4. Przez Admin SDK zapisuje propozycję do kolekcji bufora (np. `booking_proposals`).
5. Operator w module **02 Dostawy** zatwierdza lub odrzuca propozycję jednym kliknięciem.
