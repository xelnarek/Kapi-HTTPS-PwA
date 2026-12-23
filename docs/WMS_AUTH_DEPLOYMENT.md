# Logowanie WMS loginem i hasłem — wdrożenie

## Model działania

- Operator wpisuje własny login (np. piotr) i hasło.
- Frontend mapuje login na wewnętrzny adres Firebase Authentication w domenie users.kapikluska.app. Pracownik nie wpisuje ani nie musi posiadać skrzynki e-mail.
- Każdy pracownik ma osobny UID Firebase Authentication.
- Dane WMS nadal są przechowywane we wspólnej, nazwanej bazie Firestore ai-studio-kapikluskawms-46ec0d18-561c-48fb-a204-488fd1c619a9.
- Tworzenie, blokowanie, zmiana roli, zmiana hasła i usuwanie kont są wykonywane przez Firebase Cloud Functions z Admin SDK. Przeglądarka nie ma uprawnień do tworzenia tożsamości.

## Wymagania przed uruchomieniem

1. Projekt Firebase kapi-kluska musi mieć włączoną metodę Authentication → Sign-in method → Email/Password.
2. Projekt musi mieć plan Blaze dla wdrożenia Cloud Functions.
3. Firebase CLI musi być zalogowany kontem, które ma uprawnienia do wdrażania Functions i reguł Firestore.
4. Ustaw jednorazowy sekret bootstrapu. Nie zapisuj go w repozytorium i nie umieszczaj w plikach .env.

## Pierwsze wdrożenie

Z katalogu repozytorium:

```bash
firebase use kapi-kluska
firebase functions:secrets:set WMS_BOOTSTRAP_KEY
firebase deploy --only functions,firestore --project kapi-kluska
```

Przy poleceniu ustawiania sekretu wpisz długi, losowy klucz. Funkcja bootstrapWmsAdmin przyjmuje go tylko wtedy, gdy blokada system_meta/wms-admin-bootstrap jeszcze nie istnieje. Po udanym utworzeniu pierwszego Administratora nie można ponownie wykonać bootstrapu.

## Pierwsze konto

1. Otwórz HTTPS PWA.
2. Rozwiń „Pierwsze uruchomienie — utwórz Administratora”.
3. Wpisz jednorazowy klucz z Firebase Secret Manager.
4. Utwórz konto piotr z nazwą Piotr i silnym hasłem.
5. Zaloguj się loginem piotr i utworzonym hasłem.

Hasła nowych kont muszą mieć 10–128 znaków. PIN 1234 nie jest dopuszczany dla kont chmurowych.

## Zarządzanie personelem

Po zalogowaniu jako ADMIN przejdź do Global → Zespół → Konta WMS. Administrator może:

- tworzyć konta pracowników z unikalnym loginem;
- przypisywać role ADMIN, MANAGER, OFFICE lub WAREHOUSE;
- zmieniać hasła;
- blokować i odblokowywać konta;
- usuwać dostęp i tożsamość Firebase pracownika.

Usunięcie konta jest logiczne w dokumentach uprawnień i fizyczne w Firebase Authentication. Historia paczek, odpraw, wydań i audytów nie jest usuwana. Login pozostaje zarezerwowany w dokumentach historycznych, aby nie przypisać dawnych operacji nowemu pracownikowi.

Po zmianie hasła/roli lub blokadzie funkcja ustawia sessionRevokedAt w milisekundach i unieważnia refresh tokens. Reguły Firestore porównują auth_time (sekundy) × 1000 z tym znacznikiem i odrzucają wszystkie tokeny wystawione przed cofnięciem.

## GitHub Actions / Cloud Functions

GitHub Pages publikuje wyłącznie statyczny frontend. Nie uruchamia serwera Express ani endpointu API lokalnego logowania. Cloud Functions są osobną usługą Firebase.

Opcjonalne wdrożenie z GitHub Actions wymaga sekretu repozytorium FIREBASE_SERVICE_ACCOUNT_KAPI_KLUSKA z kluczem konta serwisowego, które może wdrażać Functions i Firestore. Sam workflow Pages nie wdraża backendu.

## Uwaga migracyjna

Istniejące konta Google z poprzednich wersji nie są automatycznie zamieniane na konta login/hasło. Po wdrożeniu nowa aplikacja odrzuca sesje Google/anonimowe i wymaga WMS loginu. Stare dokumenty i historia pozostają w bazie. Konta historyczne należy przejrzeć w panelu zespołu i zablokować te, które nie powinny już mieć dostępu.
