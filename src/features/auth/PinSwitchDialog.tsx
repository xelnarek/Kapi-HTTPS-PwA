import { useEffect, useState } from 'react';
import { KeyRound, Lock, X } from 'lucide-react';
import type { ShiftOperator } from '../../types/auth';
import { WarehouseFormatters } from '../../utils/formatters';
import { verifyOperatorPin, verifyPinChange } from '../../utils/pinCrypto';

interface PinSwitchDialogProps {
  open: boolean;
  operators: ShiftOperator[];
  activeOperatorId: string;
  onClose: () => void;
  onUpdateOperators: (next: ShiftOperator[]) => void;
  onSelectOperator: (operatorId: string) => void;
}

export function PinSwitchDialog({
  open,
  operators,
  activeOperatorId,
  onClose,
  onUpdateOperators,
  onSelectOperator,
}: PinSwitchDialogProps) {
  const [mode, setMode] = useState<'SWITCH' | 'CHANGE'>('SWITCH');
  const [targetId, setTargetId] = useState(activeOperatorId);
  const [pin, setPin] = useState('');
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setTargetId(activeOperatorId);
      setPin('');
      setCurrentPin('');
      setNewPin('');
      setError(null);
      setInfo(null);
      setMode('SWITCH');
    }
  }, [open, activeOperatorId]);

  if (!open) return null;

  const target = operators.find((o) => o.id === targetId) ?? operators[0];
  const isLocked = Boolean(target?.lockedUntil && target.lockedUntil > Date.now());

  const handleSwitch = async () => {
    if (!target) return;
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const res = await verifyOperatorPin(target, pin);
      const updated = operators.map((op) =>
        op.id === target.id
          ? { ...op, failedAttempts: res.failedAttempts, lockedUntil: res.lockedUntil }
          : op,
      );
      onUpdateOperators(updated);
      if (res.ok) {
        onSelectOperator(target.id);
        onClose();
      } else {
        setError(res.error ?? 'Nieprawidłowy kod PIN.');
        setPin('');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleChangePin = async () => {
    if (!target) return;
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const res = await verifyPinChange(target, currentPin, newPin);
      if (!res.ok || !res.creds) {
        setError(res.error ?? 'Nie udało się zmienić kodu PIN.');
        return;
      }
      const updated = operators.map((op) =>
        op.id === target.id
          ? {
              ...op,
              pinHash: res.creds!.pinHash,
              pinSalt: res.creds!.pinSalt,
              failedAttempts: 0,
              lockedUntil: null,
            }
          : op,
      );
      onUpdateOperators(updated);
      setInfo('Kod PIN został zaktualizowany (PBKDF2 + sól 16 B).');
      setCurrentPin('');
      setNewPin('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B0E12]/80 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pin-switch-title"
      data-hid-block="true"
    >
      <div className="w-full max-w-sm rounded-2xl bg-[#1B222C] border border-[#313E50] p-5 shadow-2xl">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-[#6B9EC8]" aria-hidden="true" />
            <h2 id="pin-switch-title" className="text-[16px] font-semibold text-[#E3E8EF]">
              Operator zmiany (PIN)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] -mr-1.5 flex items-center justify-center rounded-lg text-[#8896AA] hover:text-[#E3E8EF] hover:bg-[#232C38]"
            aria-label="Zamknij"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <p className="mt-1.5 text-[12px] text-[#8896AA] leading-relaxed">
          PIN przełącza wyłącznie podpis operatora na współdzielonym telefonie — nie nadaje uprawnień serwera.
        </p>

        <div className="mt-4 grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#0F1318] border border-[#26303D]">
          <button
            type="button"
            onClick={() => {
              setMode('SWITCH');
              setError(null);
              setInfo(null);
            }}
            className={`min-h-[40px] rounded-lg text-[13px] font-semibold transition-colors ${
              mode === 'SWITCH'
                ? 'bg-[#1B222C] border border-[#6B9EC8] text-[#E3E8EF]'
                : 'text-[#8896AA] hover:text-[#E3E8EF]'
            }`}
          >
            Przełącz
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('CHANGE');
              setError(null);
              setInfo(null);
            }}
            className={`min-h-[40px] rounded-lg text-[13px] font-semibold transition-colors ${
              mode === 'CHANGE'
                ? 'bg-[#1B222C] border border-[#6B9EC8] text-[#E3E8EF]'
                : 'text-[#8896AA] hover:text-[#E3E8EF]'
            }`}
          >
            Zmień PIN
          </button>
        </div>

        <div className="mt-4 space-y-3">
          <div>
            <label htmlFor="pin-operator-select" className="block text-[12px] text-[#8896AA] mb-1">
              Operator
            </label>
            <select
              id="pin-operator-select"
              value={targetId}
              onChange={(e) => {
                setTargetId(e.target.value);
                setError(null);
                setInfo(null);
              }}
              className="w-full min-h-[46px] px-3 rounded-xl bg-[#0F1318] border border-[#313E50] text-[14px] text-[#E3E8EF]"
            >
              {operators.map((op) => (
                <option key={op.id} value={op.id}>
                  {op.name} ({op.roleLabel})
                </option>
              ))}
            </select>
          </div>

          {isLocked && target?.lockedUntil && (
            <div className="flex items-center gap-2 rounded-xl bg-[#E06C6C]/12 border border-[#E06C6C]/40 p-2.5 text-[12px] text-[#E3E8EF]">
              <Lock className="w-4 h-4 text-[#E06C6C] shrink-0" aria-hidden="true" />
              <span className="tabular-nums">
                Blokada po 5 próbach. Pozostało {WarehouseFormatters.formatLockRemaining(target.lockedUntil)}.
              </span>
            </div>
          )}

          {mode === 'SWITCH' ? (
            <div>
              <label htmlFor="pin-input" className="block text-[12px] text-[#8896AA] mb-1">
                Kod PIN (4 cyfry)
              </label>
              <input
                id="pin-input"
                type="password"
                inputMode="numeric"
                maxLength={4}
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="••••"
                className="w-full min-h-[48px] px-3 rounded-xl bg-[#0F1318] border border-[#313E50] text-center font-mono text-[20px] tracking-[0.4em] text-[#E3E8EF] tabular-nums"
              />
            </div>
          ) : (
            <>
              {target?.pinHash && (
                <div>
                  <label htmlFor="current-pin" className="block text-[12px] text-[#8896AA] mb-1">
                    Obecny PIN (wymagany)
                  </label>
                  <input
                    id="current-pin"
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    value={currentPin}
                    onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    placeholder="••••"
                    className="w-full min-h-[46px] px-3 rounded-xl bg-[#0F1318] border border-[#313E50] text-center font-mono text-[18px] tracking-[0.4em] text-[#E3E8EF] tabular-nums"
                  />
                </div>
              )}
              <div>
                <label htmlFor="new-pin" className="block text-[12px] text-[#8896AA] mb-1">
                  Nowy PIN (4 cyfry)
                </label>
                <input
                  id="new-pin"
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  value={newPin}
                  onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="••••"
                  className="w-full min-h-[46px] px-3 rounded-xl bg-[#0F1318] border border-[#313E50] text-center font-mono text-[18px] tracking-[0.4em] text-[#E3E8EF] tabular-nums"
                />
              </div>
            </>
          )}

          {error && <p className="text-[12px] text-[#E06C6C]">{error}</p>}
          {info && <p className="text-[12px] text-[#3BB273]">{info}</p>}

          <button
            type="button"
            disabled={busy || (mode === 'SWITCH' && isLocked)}
            onClick={() => void (mode === 'SWITCH' ? handleSwitch() : handleChangePin())}
            className="w-full min-h-[48px] px-4 rounded-xl bg-[#6B9EC8] hover:bg-[#82B0D6] disabled:opacity-50 text-[#0B0E12] text-[14px] font-bold transition-colors"
          >
            {mode === 'SWITCH' ? 'Zatwierdź przełączenie' : 'Zapisz nowy PIN'}
          </button>
        </div>
      </div>
    </div>
  );
}
