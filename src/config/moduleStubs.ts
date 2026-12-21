import type { GlobalTab, PaczkiTab } from '../types/auth';

export interface StubMeta {
  title: string;
  phase: 'Krok 2' | 'Krok 3';
  summary: string;
  contracts: readonly string[];
}

export const PACZKI_STUBS: Record<Exclude<PaczkiTab, 'SKANUJ' | 'BAZA'>, StubMeta> = {
  BUFOR: {
    title: 'BUFOR',
    phase: 'Krok 2',
    summary:
      'Widok paczek tymczasowo odłożonych do wyjaśnienia, z priorytetem oraz automatycznym czyszczeniem po wydaniu.',
    contracts: [
      'Kolekcja packages z filtrem status == ZOSTAJE oraz isDemoOrTest == false.',
      'Wspólny mechanizm batchUpdatePackageSector / batchUpdatePackageStatus.',
      'Kolejka offline z backoff 2s -> 120s i barierą CLEAR_COLLECTION.',
    ],
  },
  T1_MRN: {
    title: 'T1/MRN',
    phase: 'Krok 2',
    summary:
      'Rejestr nietypowych przesyłek oraz procedur tranzytowych T1/MRN z przypisanymi terminami.',
    contracts: [
      'Kolekcja atypical_records z polem mrnRef oraz walidacją enumów w firestore.rules.',
      'Bezpieczny eksport CSV UTF-8 BOM z ochroną przed Formula Injection.',
      'Kontrakt importu XLSX (limity ZIP: 10 MB/wpis, 32 MB całość).',
    ],
  },
  RAPORT: {
    title: 'RAPORT',
    phase: 'Krok 2',
    summary:
      'Generator raportów dziennych, wydruków ZPL/PDF oraz podsumowań zmianowych dla działu Paczki.',
    contracts: [
      'Escape HTML przez jedyną funkcję src/utils/escapeHtml.ts.',
      'Bezpieczny eksport CSV RFC 4180 przez src/utils/csvSafe.ts.',
      'Bundlowane kody 1D/2D (jsbarcode, bwip-js + fallback qrcode).',
    ],
  },
};

export function getGlobalStub(tab: Exclude<GlobalTab, 'PULPIT'>, roleLabel: string): StubMeta {
  const map: Record<Exclude<GlobalTab, 'PULPIT'>, StubMeta> = {
    DOSTAWY: {
      title: 'DOSTAWY',
      phase: 'Krok 2',
      summary: 'Przyjęcie dostaw CFS, kontrola plomb, formowanie palet oraz zamykanie etapu przyjęcia.',
      contracts: [
        'Kolekcje gate_deliveries i gate_units + bufor osieroconych jednostek (orphanBuffer.ts).',
        'Etapy procesu: przyjęcie -> palety -> zdjęcia -> zamknięcie -> raport 100% -> wydanie/TIR -> archiwum.',
        'Kompresja zdjęć przez <canvas> (max 1280px, JPEG 82%).',
      ],
    },
    WYDANIA: {
      title: 'WYDANIA',
      phase: 'Krok 2',
      summary: 'Kontrola raportów wywozowych 100%, kompletacja pod załadunek i wysyłka transportów TIR.',
      contracts: [
        'Kolekcje gate_dispatches, gate_dispatch_units oraz niemutowalna gate_dispatch_reopen_history.',
        'Wspólny selektor isExportMissingReport(delivery) z izolacją isDemoOrTest.',
        'Bariera uprawnień ADMIN/MANAGER przy usuwaniu wpisów.',
      ],
    },
    STANY: {
      title: 'STANY',
      phase: 'Krok 2',
      summary: 'Bieżące stany magazynowe palet i jednostek ładunkowych z szybką wyszukiwarką oraz blokadami.',
      contracts: [
        'Kolekcja gate_units z limitowanymi listenerami (where + limit).',
        'Archiwum ładowane wyłącznie na żądanie (getDocs + startAfter).',
        'Konflikty wykrywane przez porównanie serverUpdatedAt.',
      ],
    },
    BRAMA: {
      title: 'BRAMA',
      phase: 'Krok 3',
      summary: 'Obsługa bramy, awizacji aut i ewidencji kierowców z automatycznym TTL zgodnym z RODO.',
      contracts: [
        'Kolekcja gate_drivers z polem retentionExpiresAt.',
        'Odczyt danych kierowców ograniczony w regułach do ról ADMIN, MANAGER, OFFICE.',
        'Zero niebezpiecznych mostków BLE/RFID/raw TCP w przeglądarce.',
      ],
    },
    KARTOTEKA: {
      title: 'KARTOTEKA',
      phase: 'Krok 3',
      summary: 'Kartoteka fotograficzna dostaw przechowywana wyłącznie w Firebase Storage (bez podwójnego Base64 w bazie).',
      contracts: [
        'Ścieżka Storage: gate_photos/{deliveryId}/{photoId}.jpg (limit 5 MiB, image/jpeg).',
        'Kolekcja gate_photos z retentionExpiresAt oraz stanem SYNCED dopiero po ACK uploadu.',
        'Usuwanie zdjęć wyłącznie przez role ADMIN / MANAGER.',
      ],
    },
    ZESPOL: {
      title: 'ZESPÓŁ I LOG',
      phase: 'Krok 3',
      summary: 'Zarządzanie rolami operatorów magazynu oraz przegląd niemutowalnego dziennika audytu.',
      contracts: [
        'Kolekcje authorized_users oraz gate_user_roles (ADMIN, MANAGER, OFFICE, WAREHOUSE).',
        'Niemutowalne kolekcje audit_logs oraz gate_audit (allow update, delete: if false).',
        `Twoja bieżąca rola sesji: ${roleLabel}.`,
      ],
    },
  };
  return map[tab];
}
