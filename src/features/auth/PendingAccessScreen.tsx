import { useMemo, useState } from 'react';
import { Check, Copy, Database, ExternalLink, LogOut, RefreshCw, ShieldAlert } from 'lucide-react';
import { getFirebaseEnv } from '../../config/env';

export interface PendingAccessInfo {
  uid: string;
  email: string;
  displayName: string;
  isAnonymous?: boolean;
}

interface PendingAccessScreenProps {
  access: PendingAccessInfo;
  checking?: boolean;
  error?: string | null;
  onRetry: () => void;
  onLogout: () => void;
}

export function PendingAccessScreen({
  access,
  checking = false,
  error = null,
  onRetry,
  onLogout,
}: PendingAccessScreenProps) {
  const env = getFirebaseEnv();
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const consoleUrl = useMemo(() => {
    const dbSegment = env.databaseId && env.databaseId !== '(default)' ? env.databaseId : '(default)';
    return `https://console.firebase.google.com/project/${encodeURIComponent(env.projectId)}/firestore/databases/${encodeURIComponent(dbSegment)}/data`;
  }, [env.databaseId, env.projectId]);

  const authorizedJson = useMemo(
    () =>
      JSON.stringify(
        {
          uid: access.uid,
          displayName: access.displayName || 'Administrator',
          role: 'ADMIN',
          enabled: true,
          updatedAt: Date.now(),
          updatedByUid: access.uid,
          schemaVersion: 1,
        },
        null,
        2,
      ),
    [access.displayName, access.uid],
  );

  const roleJson = useMemo(
    () =>
      JSON.stringify(
        {
          uid: access.uid,
          role: 'ADMIN',
          enabled: true,
          updatedAt: Date.now(),
          updatedByUid: access.uid,
          schemaVersion: 1,
        },
        null,
        2,
      ),
    [access.uid],
  );

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      setCopiedKey(null);
    }
  };

  return (
    <main className="min-h-screen bg-[#0B0E12] text-[#E3E8EF] flex items-center justify-center p-4">
      <section
        className="w-full max-w-lg rounded-2xl bg-[#141920] border border-[#26303D] p-5 space-y-4"
        aria-labelledby="pending-access-title"
      >
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-xl bg-[#D6983A]/15 border border-[#D6983A]/35 flex items-center justify-center shrink-0">
            <ShieldAlert className="w-5 h-5 text-[#D6983A]" aria-hidden="true" />
          </div>
          <div className="min-w-0 space-y-1">
            <h1 id="pending-access-title" className="text-[19px] font-semibold text-[#E3E8EF] leading-tight">
              Konto czeka na nadanie dostępu
            </h1>
            <p className="text-[13px] text-[#97A3B4] leading-snug">
              Twoja prośba została automatycznie wysłana do Administratora. Ekran otworzy się sam zaraz po zatwierdzeniu konta.
            </p>
          </div>
        </div>

        <div className="rounded-xl bg-[#3BB273]/10 border border-[#3BB273]/30 px-3 py-2 flex items-center gap-2 text-[12px] text-[#3BB273]">
          <span className="w-2 h-2 rounded-full bg-[#3BB273] animate-pulse shrink-0" aria-hidden="true" />
          <span>Nasłuch uprawnień na żywo aktywny</span>
        </div>

        <div className="rounded-xl bg-[#0F1318] border border-[#26303D] p-3 space-y-2 text-[12px]">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-[#8896AA]">{access.isAnonymous ? 'Tryb wejścia' : 'Konto Google'}</span>
            <span className="text-[#E3E8EF] font-medium break-all">
              {access.isAnonymous ? `Sesja anonimowa · ${access.displayName || 'Gość'}` : (access.email || '—')}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[#8896AA] shrink-0">UID</span>
            <div className="flex items-center gap-1.5 min-w-0">
              <code className="font-mono text-[11px] text-[#6B9EC8] truncate max-w-[190px] sm:max-w-[260px]">
                {access.uid}
              </code>
              <button
                type="button"
                onClick={() => void copyText('uid', access.uid)}
                className="min-h-[30px] px-2 rounded-lg bg-[#1B222C] border border-[#26303D] text-[#E3E8EF] flex items-center gap-1 shrink-0"
                aria-label="Kopiuj UID"
              >
                {copiedKey === 'uid' ? (
                  <Check className="w-3.5 h-3.5 text-[#3BB273]" aria-hidden="true" />
                ) : (
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>
          <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#1E2631]">
            <span className="text-[#8896AA] flex items-center gap-1 shrink-0">
              <Database className="w-3.5 h-3.5" aria-hidden="true" />
              Projekt / Baza
            </span>
            <span className="font-mono text-[11px] text-[#97A3B4] text-right break-all">
              {env.projectId} / {env.databaseId}
            </span>
          </div>
        </div>

        <details className="rounded-xl bg-[#0F1318] border border-[#26303D] p-3 space-y-2.5 text-[12px]">
          <summary className="cursor-pointer font-semibold text-[#97A3B4] hover:text-[#E3E8EF]">
            Ręczna instrukcja awaryjna (konsola Firebase)
          </summary>
          <div className="space-y-2.5 pt-2">
            <div className="text-[12px] text-[#97A3B4] leading-snug">
              Jeśli konto wymaga ręcznego nadania roli w konsoli Firebase, utwórz dwa dokumenty o ID równym Twojemu UID:
            </div>

            <div className="rounded-xl bg-[#141920] border border-[#26303D] p-2.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[11px] text-[#E3E8EF] break-all">
                  1. authorized_users/{access.uid}
                </span>
                <button
                  type="button"
                  onClick={() => void copyText('auth', authorizedJson)}
                  className="min-h-[28px] px-2 rounded-md bg-[#1B222C] border border-[#26303D] text-[11px] font-semibold text-[#E3E8EF] flex items-center gap-1 shrink-0"
                >
                  {copiedKey === 'auth' ? <Check className="w-3 h-3 text-[#3BB273]" aria-hidden="true" /> : <Copy className="w-3 h-3" aria-hidden="true" />}
                  <span>{copiedKey === 'auth' ? 'Skopiowano' : 'Kopiuj'}</span>
                </button>
              </div>
              <pre className="text-[11px] font-mono text-[#97A3B4] overflow-x-auto leading-relaxed">
                {authorizedJson}
              </pre>
            </div>

            <div className="rounded-xl bg-[#141920] border border-[#26303D] p-2.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[11px] text-[#E3E8EF] break-all">
                  2. gate_user_roles/{access.uid}
                </span>
                <button
                  type="button"
                  onClick={() => void copyText('role', roleJson)}
                  className="min-h-[28px] px-2 rounded-md bg-[#1B222C] border border-[#26303D] text-[11px] font-semibold text-[#E3E8EF] flex items-center gap-1 shrink-0"
                >
                  {copiedKey === 'role' ? <Check className="w-3 h-3 text-[#3BB273]" aria-hidden="true" /> : <Copy className="w-3 h-3" aria-hidden="true" />}
                  <span>{copiedKey === 'role' ? 'Skopiowano' : 'Kopiuj'}</span>
                </button>
              </div>
              <pre className="text-[11px] font-mono text-[#97A3B4] overflow-x-auto leading-relaxed">
                {roleJson}
              </pre>
            </div>
          </div>
        </details>

        {error && (
          <div className="rounded-xl bg-[#E06C6C]/15 border border-[#E06C6C]/45 px-3 py-2 text-[12px] text-[#E06C6C]">
            {error}
          </div>
        )}

        <div className="space-y-2 pt-1">
          <button
            type="button"
            disabled={checking}
            onClick={onRetry}
            className="w-full min-h-[46px] px-4 rounded-xl bg-[#6B9EC8] text-[#0B0E12] text-[14px] font-semibold hover:bg-[#82B0D6] disabled:opacity-60 flex items-center justify-center gap-2"
          >
            <RefreshCw className={`w-4 h-4 ${checking ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{checking ? 'Sprawdzam dostęp...' : 'Sprawdź dostęp ponownie'}</span>
          </button>

          <div className="grid grid-cols-2 gap-2">
            <a
              href={consoleUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[42px] px-3 rounded-xl bg-[#1B222C] border border-[#26303D] hover:border-[#6B9EC8]/60 text-[12px] font-semibold text-[#E3E8EF] flex items-center justify-center gap-1.5"
            >
              <ExternalLink className="w-3.5 h-3.5 text-[#6B9EC8]" aria-hidden="true" />
              <span>Konsola Firebase</span>
            </a>
            <button
              type="button"
              onClick={onLogout}
              className="min-h-[42px] px-3 rounded-xl bg-[#1B222C] border border-[#26303D] hover:border-[#E06C6C]/50 text-[12px] font-semibold text-[#E3E8EF] flex items-center justify-center gap-1.5"
            >
              <LogOut className="w-3.5 h-3.5 text-[#97A3B4]" aria-hidden="true" />
              <span>Wyloguj się</span>
            </button>
          </div>
        </div>
      </section>
    </main>
  );
}
