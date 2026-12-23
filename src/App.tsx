import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppOverlays } from './components/AppOverlays';
import { AppShell } from './components/AppShell';
import { ErrorBoundary } from './components/ErrorBoundary';
import type { ToastMessage } from './components/ToastBanner';
import { INITIAL_OPERATORS, INITIAL_PRINTER_STATUS, INITIAL_SYNC, TITLES_GLOBAL, TITLES_PACZKI } from './config/appDefaults';
import { isMockModeAllowed } from './config/env';
import { DRAFT_KEYS } from './config/constants';
import { loadDevicePrefs, saveDevicePrefs, subscribeDevicePrefs } from './config/devicePrefs';
import { loadDraft } from './db/kapiDb';
import { useWmsAuth } from './features/auth/wmsAuthHook';
import { DeactivatedScreen } from './features/auth/DeactivatedScreen';
import { WmsLoginScreen } from './features/auth/WmsLoginScreen';
import { PendingAccessScreen } from './features/auth/PendingAccessScreen';
import { GlobalTabRouter } from './features/global/GlobalTabRouter';
import { PaczkiTabRouter } from './features/packages/PaczkiTabRouter';
import { useZebraState } from './features/zebra/useZebraState';
import { useHidScanner } from './hooks/useHidScanner';
import { usePackageHandlers } from './hooks/usePackageHandlers';
import { usePwaAndVoice } from './hooks/usePwaAndVoice';
import { useRepoSync } from './hooks/useRepoSync';
import { subscribeActiveUsersFirebase } from './services/activePresenceService';
import { computeGlobalDashboardSummary } from './services/gateSelectors';
import { getWmsRepository, type GateStateSnapshot } from './services/repository';
import { syncEngine } from './sync/syncEngine';
import type { Department, GlobalTab, PaczkiTab, ShiftOperator } from './types/auth';
import type { GateAuditEntry, GateDelivery, GateDispatch, GateDispatchReopenEntry, GateDispatchUnit, GateDriver, GatePhoto, GateScopeFilter, GateUnit } from './types/gate';
import { PackageSector, PackageStatus, type AtypicalRecord, type CarrierScanMode, type PackageRecord } from './types/packages';
import type { SyncSnapshot } from './types/sync';
import type { LocalPhotoRecord } from './types/t1AndBuffer';
import { parseAwbInput } from './utils/awbValidator';

export default function App() {
  const auth = useWmsAuth();
  const repo = useMemo(
    () => getWmsRepository(),
    [auth.user?.uid, auth.user?.isMock, auth.user?.authProvider],
  );

  const [department, setDepartment] = useState<Department>('PACZKI');
  const [paczkiTab, setPaczkiTab] = useState<PaczkiTab>('SKANUJ');
  const [globalTab, setGlobalTab] = useState<GlobalTab>('PULPIT');
  const [globalScope, setGlobalScope] = useState<GateScopeFilter>('WSZYSTKO');

  const [packages, setPackages] = useState<PackageRecord[]>([]);
  const [atypicalRecords, setAtypicalRecords] = useState<AtypicalRecord[]>([]);
  const [deliveries, setDeliveries] = useState<GateDelivery[]>([]);
  const [units, setUnits] = useState<GateUnit[]>([]);
  const [dispatches, setDispatches] = useState<GateDispatch[]>([]);
  const [dispatchUnits, setDispatchUnits] = useState<GateDispatchUnit[]>([]);
  const [reopenHistory, setReopenHistory] = useState<GateDispatchReopenEntry[]>([]);
  const [photos, setPhotos] = useState<GatePhoto[]>([]);
  const [localPhotos, setLocalPhotos] = useState<LocalPhotoRecord[]>([]);
  const [drivers, setDrivers] = useState<GateDriver[]>([]);
  const [gateAudit, setGateAudit] = useState<GateAuditEntry[]>([]);
  const [syncSnap, setSyncSnap] = useState<SyncSnapshot>(INITIAL_SYNC);

  const [zebraOpen, setZebraOpen] = useState(false);
  const [pinDialogOpen, setPinDialogOpen] = useState(false);
  const [deadLettersOpen, setDeadLettersOpen] = useState(false);
  const [conflictsOpen, setConflictsOpen] = useState(false);
  const [shiftHandoverOpen, setShiftHandoverOpen] = useState(false);
  const [voiceSettingsOpen, setVoiceSettingsOpen] = useState(false);
  const [onlineDevicesCount, setOnlineDevicesCount] = useState<number | undefined>(undefined);
  const [hidEnabled, setHidEnabled] = useState(() => loadDevicePrefs().hidEnabled);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  useEffect(() => subscribeDevicePrefs((p) => setHidEnabled(p.hidEnabled)), []);

  const [operators, setOperators] = useState<ShiftOperator[]>(INITIAL_OPERATORS);
  const [activeOperatorId, setActiveOperatorId] = useState<string>(INITIAL_OPERATORS[0].id);

  const activeOperator = useMemo(
    () => operators.find((o) => o.id === activeOperatorId) ?? operators[0],
    [operators, activeOperatorId],
  );

  const notify = useCallback((kind: ToastMessage['kind'], text: string) => {
    setToast({ id: Date.now(), kind, text });
  }, []);

  const notifyByTone = useCallback(
    (msg: string, tone: 'info' | 'warning' | 'danger' = 'info') => {
      const kind: ToastMessage['kind'] = tone === 'danger' ? 'err' : tone === 'warning' ? 'warn' : 'info';
      notify(kind, msg);
    },
    [notify],
  );

  const zebra = useZebraState(notifyByTone);
  const pwa = usePwaAndVoice(notify);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    void loadDraft(DRAFT_KEYS.GLOBAL_SCOPE).then((val) => {
      if (val === 'WSZYSTKO' || val === 'BIURO' || val === 'MAGAZYN') {
        setGlobalScope(val);
      }
    });
  }, []);

  useEffect(() => {
    if (isMockModeAllowed() && !auth.user) {
      const params = new URLSearchParams(window.location.search);
      if (params.get('autostart') === '1' || params.get('mock') === '1') {
        if (params.get('dept') === 'global') setDepartment('GLOBAL');
        auth.enterMockMode();
      }
    }
  }, [auth]);

  const handleGateData = useCallback((data: GateStateSnapshot) => {
      setDeliveries(data.deliveries);
      setUnits(data.units);
      setDispatches(data.dispatches);
      setDispatchUnits(data.dispatchUnits);
      setReopenHistory(data.reopenHistory);
      setPhotos(data.photos);
      setLocalPhotos(data.localPhotos);
      setDrivers(data.drivers);
    setGateAudit(data.gateAudit);
  }, []);

  useRepoSync({
    user: auth.user,
    repo,
    department,
    onPackages: setPackages,
    onAtypicalRecords: setAtypicalRecords,
    onGateData: handleGateData,
    onSyncSnap: setSyncSnap,
  });

  useEffect(() => {
    if (!auth.user || repo.mode !== 'FIREBASE') {
      setOnlineDevicesCount(undefined);
      return;
    }
    return subscribeActiveUsersFirebase((entries) => {
      setOnlineDevicesCount(entries.filter((e) => e.isOnline).length);
    });
  }, [auth.user, repo]);

  const globalSummary = useMemo(
    () => computeGlobalDashboardSummary({ deliveries, units, dispatches, photos, localPhotos }),
    [deliveries, units, dispatches, photos, localPhotos],
  );

  const pkgHandlers = usePackageHandlers({
    uid: auth.user?.uid,
    userRole: auth.user?.role,
    operatorName: activeOperator.name,
    packages,
    repo,
    notify,
  });

  const handleToggleHid = useCallback(() => {
    const next = saveDevicePrefs({ hidEnabled: !hidEnabled });
    setHidEnabled(next.hidEnabled);
    notify('info', next.hidEnabled ? 'Czytnik HID (USB/BT) włączony.' : 'Czytnik HID wyłączony.');
  }, [hidEnabled, notify]);

  const handleHidFallback = useCallback(
    (code: string) => {
      if (department === 'PACZKI') {
        const parsed = parseAwbInput(code, { singleScan: true });
        if (parsed.length > 0) {
          void pkgHandlers.handleScanSubmit(parsed, {
            sector: PackageSector.BRAK,
            multiEnabled: false,
            multiTotal: 1,
            carrierOverride: 'ALL' as CarrierScanMode,
          });
          return;
        }
      }
      notify('info', `Odczyt HID: ${code}`);
    },
    [department, pkgHandlers, notify],
  );

  const pendingPackagesCount = useMemo(
    () => packages.filter((p) => !p.isDemoOrTest && p.status !== PackageStatus.WYDANE).length,
    [packages],
  );

  useHidScanner(Boolean(auth.user) && hidEnabled, handleHidFallback);

  if (auth.deactivated) return <DeactivatedScreen onLogout={() => void auth.logout()} />;
  if (auth.pendingAccess) return <PendingAccessScreen access={auth.pendingAccess} checking={auth.checkingAccess} error={auth.error} onRetry={() => void auth.recheckAccess()} onLogout={() => void auth.logout()} />;
  if (!auth.user) {
    return (
      <WmsLoginScreen
        selectedDepartment={department}
        firebaseConfigured={auth.firebaseConfigured}
        isMockAllowed={auth.isMockAllowed}
        loading={auth.loading}
        error={auth.error}
        onSelectDepartment={setDepartment}
        onLogin={(username, password) => auth.signIn(username, password)}
        onBootstrapAdmin={(payload) => auth.bootstrapAdmin(payload)}
        onEnterMock={auth.enterMockMode}
      />
    );
  }

  const currentUser = auth.user;
  const title = department === 'PACZKI' ? TITLES_PACZKI[paczkiTab] : TITLES_GLOBAL[globalTab];
  const printerStatus = {
    ...INITIAL_PRINTER_STATUS,
    mode: zebra.config.bridgeUrl ? ('LAN_BRIDGE' as const) : ('PDF_FALLBACK' as const),
    connected: zebra.bridgeOnline,
  };

  return (
    <>
      <AppShell
        title={title}
        department={department}
        paczkiTab={paczkiTab}
        globalTab={globalTab}
        pendingPackagesCount={pendingPackagesCount}
        repoMode={repo.mode}
        statusLabelOverride={currentUser.authProvider === 'LOCAL_PASS' ? 'LOKALNY' : undefined}
        connection={syncSnap.connection}
        pendingCount={syncSnap.pendingCount}
        deadLetterCount={syncSnap.deadLetterCount}
        conflictCount={syncSnap.conflictCount}
        onlineDevicesCount={onlineDevicesCount}
        pausedForAuth={syncSnap.pausedForAuth}
        lastSyncAt={syncSnap.lastSyncAt}
        quotaExceeded={syncSnap.quotaExceeded}
        updateAvailable={pwa.updateAvailable}
        printerConnected={zebra.bridgeOnline}
        printerQueuedCount={zebra.queuedCount}
        printerHasError={zebra.hasError}
        ttsMuted={pwa.ttsMuted}
        hidEnabled={hidEnabled}
        hasPlVoice={pwa.plVoiceOk}
        onSyncNow={() => {
          void (async () => {
            await syncEngine.forceFlush();
            if (repo.forceCloudRefresh) await repo.forceCloudRefresh();
            const offline = typeof navigator !== 'undefined' && !navigator.onLine;
            notify(
              offline ? 'warn' : 'info',
              offline
                ? 'Brak połączenia z siecią — zmiany czekają w kolejce offline.'
                : 'Zsynchronizowano kolejkę i odświeżono dane z chmury.',
            );
          })();
        }}
        onSelectPaczkiTab={setPaczkiTab}
        onSelectGlobalTab={setGlobalTab}
        onToggleTts={pwa.toggleTts}
        onToggleHid={handleToggleHid}
        onOpenVoiceSettings={() => setVoiceSettingsOpen(true)}
        onOpenShiftHandover={() => setShiftHandoverOpen(true)}
        onOpenZebra={() => setZebraOpen(true)}
        onSwitchDepartment={() => { setDepartment((d) => (d === 'PACZKI' ? 'GLOBAL' : 'PACZKI')); setZebraOpen(false); }}
        onOpenDeadLetters={() => setDeadLettersOpen(true)}
        onOpenConflicts={() => setConflictsOpen(true)}
        onApplySwUpdate={pwa.applyOrCheckUpdate}
        onLogout={() => void auth.logout()}
      >
        <ErrorBoundary scope="TAB" resetKey={`${department}-${paczkiTab}-${globalTab}`}>
          {department === 'PACZKI' ? (
            <PaczkiTabRouter
              activeTab={paczkiTab}
              packages={packages}
              atypicalRecords={atypicalRecords}
              deadLetterCount={syncSnap.deadLetterCount}
              uid={currentUser.uid}
              userRole={currentUser.role}
              operatorName={activeOperator.name}
              onScanSubmit={pkgHandlers.handleScanSubmit}
              onQuickIssueSector={pkgHandlers.handleQuickIssueToSector}
              onCompleteMultiPack={pkgHandlers.handleCompleteMultiPack}
              onUndoLast={pkgHandlers.handleUndoLast}
              onAssignSector={pkgHandlers.handleAssignSector}
              onBulkIssueSector={pkgHandlers.handleBulkIssueSector}
              onAssignStatus={pkgHandlers.handleAssignStatus}
              onDeletePackages={pkgHandlers.handleDeletePackages}
              onOpenZebra={zebra.openForTarget}
              onClearAll={pkgHandlers.handleClearAll}
              onBatchUpsertPackages={async (items) => { await repo.batchUpsertPackages(items); }}
              onUpsertAtypical={async (input) => { await repo.upsertAtypicalRecord(input); }}
              onBatchUpsertAtypical={async (items) => { await repo.batchUpsertAtypicalRecords(items); }}
              onDeleteAtypical={async (id) => { await repo.deleteAtypicalRecord(id, currentUser.uid, activeOperator.name); }}
              onOpenDeadLetters={() => setDeadLettersOpen(true)}
              onOpenShiftHandover={() => setShiftHandoverOpen(true)}
              onNotify={notify}
            />
          ) : (
            <GlobalTabRouter
            activeTab={globalTab}
            scope={globalScope}
            summary={globalSummary}
            connection={syncSnap.connection}
            pendingCount={syncSnap.pendingCount}
            repoMode={repo.mode}
            deliveries={deliveries}
            units={units}
            dispatches={dispatches}
            dispatchUnits={dispatchUnits}
            reopenHistory={reopenHistory}
            photos={photos}
            localPhotos={localPhotos}
            drivers={drivers}
            gateAudit={gateAudit}
            atypicalRecords={atypicalRecords}
            actorUid={currentUser.uid}
            userRole={currentUser.role}
            repo={repo}
            onChangeScope={setGlobalScope}
            onSelectTab={setGlobalTab}
            onPrintUnit={zebra.openForTarget}
            onOpenShiftHandover={() => setShiftHandoverOpen(true)}
            onToast={notifyByTone}
            teamProps={{
              authProvider: currentUser.authProvider,
              deadLetterCount: syncSnap.deadLetterCount,
              zebraOnline: zebra.bridgeOnline,
              zebraQueuedCount: zebra.queuedCount,
              updateAvailable: pwa.updateAvailable,
              isMockMode: currentUser.isMock,
              onSwitchMockRole: auth.switchMockRole,
              onOpenDeadLetters: () => setDeadLettersOpen(true),
              onCheckSwUpdate: pwa.applyOrCheckUpdate,
            }}
          />
        )}
        </ErrorBoundary>
      </AppShell>

      <AppOverlays
        zebraOpen={zebraOpen}
        setZebraOpen={setZebraOpen}
        pinDialogOpen={pinDialogOpen}
        setPinDialogOpen={setPinDialogOpen}
        deadLettersOpen={deadLettersOpen}
        setDeadLettersOpen={setDeadLettersOpen}
        conflictsOpen={conflictsOpen}
        setConflictsOpen={setConflictsOpen}
        shiftHandoverOpen={shiftHandoverOpen}
        setShiftHandoverOpen={setShiftHandoverOpen}
        voiceSettingsOpen={voiceSettingsOpen}
        setVoiceSettingsOpen={setVoiceSettingsOpen}
        packages={packages}
        atypicalRecords={atypicalRecords}
        deliveries={deliveries}
        units={units}
        dispatches={dispatches}
        drivers={drivers}
        localPhotos={localPhotos}
        pendingOutboxCount={syncSnap.pendingCount}
        deadLetterCount={syncSnap.deadLetterCount}
        activeOperator={activeOperator}
        operators={operators}
        activeOperatorId={activeOperatorId}
        onUpdateOperators={setOperators}
        onSelectOperator={(id) => {
          setActiveOperatorId(id);
          const nextOp = operators.find((o) => o.id === id);
          if (nextOp) notify('ok', `Aktywny operator zmiany: ${nextOp.name}`);
        }}
        printerStatus={printerStatus}
        zebra={zebra}
        isMockMode={currentUser.isMock}
        hidEnabled={hidEnabled}
        onToggleHid={handleToggleHid}
        activeRole={currentUser.role}
        onSwitchMockRole={auth.switchMockRole}
        deadLetters={syncSnap.deadLetters}
        conflicts={syncSnap.conflicts}
        toast={toast}
        onDismissToast={() => setToast(null)}
        onNotifyByTone={notifyByTone}
      />
    </>
  );
}
