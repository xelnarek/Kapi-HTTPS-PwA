import { useEffect } from 'react';
import { startActivePresenceHeartbeat } from '../services/activePresenceService';
import type { WmsRepository } from '../services/repository';
import { syncEngine } from '../sync/syncEngine';
import type { AuthenticatedUser, Department } from '../types/auth';
import type { GateStateSnapshot } from '../services/repository';
import type { AtypicalRecord, PackageRecord } from '../types/packages';
import type { SyncSnapshot } from '../types/sync';

interface UseRepoSyncParams {
  user: AuthenticatedUser | null;
  repo: WmsRepository;
  department: Department;
  onPackages: (items: PackageRecord[]) => void;
  onAtypicalRecords: (items: AtypicalRecord[]) => void;
  onGateData: (data: GateStateSnapshot) => void;
  onSyncSnap: (snap: SyncSnapshot) => void;
}

export function useRepoSync({
  user,
  repo,
  department,
  onPackages,
  onAtypicalRecords,
  onGateData,
  onSyncSnap,
}: UseRepoSyncParams): void {
  const uid = user?.uid ?? null;
  const role = user?.role ?? null;
  const displayName = user?.displayName ?? '';
  const authProvider = user?.authProvider ?? 'MOCK';

  useEffect(() => {
    if (!uid) return;
    let active = true;
    void repo.init().then(() => {
      if (active) repo.setActiveDepartment(department);
    });

    const unsubRepo = repo.subscribe({
      onPackages,
      onAtypicalRecords,
      onGateData,
    });
    const unsubSync = syncEngine.subscribe(onSyncSnap);

    const onVisibility = () => {
      repo.setVisibilityPaused(document.hidden);
      if (!document.hidden) void syncEngine.flush();
    };
    const onOnline = () => {
      syncEngine.notifyNetworkChange();
      void syncEngine.handleReconnect();
      void repo.refreshGateData?.();
    };
    const onOffline = () => {
      syncEngine.notifyNetworkChange();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    return () => {
      active = false;
      unsubRepo();
      unsubSync();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [uid, repo, onPackages, onAtypicalRecords, onGateData, onSyncSnap]);

  useEffect(() => {
    repo.setActiveDepartment(department);
  }, [department, repo]);

  useEffect(() => {
    if (role) repo.setUserRole?.(role);
  }, [role, repo]);

  useEffect(() => {
    if (!uid || !role || authProvider !== 'FIREBASE') return;
    return startActivePresenceHeartbeat(uid, role, displayName);
  }, [uid, role, displayName, authProvider]);
}
