import { lazy, Suspense } from 'react';
import type { ToastMessage } from '../../components/ToastBanner';
import type { UserRole } from '../../config/roles';
import type { AtypicalUpsertInput, PackageUpsertInput } from '../../services/repository';
import type { PaczkiTab } from '../../types/auth';
import type {
  AtypicalRecord,
  CarrierScanMode,
  PackageRecord,
  PackageSector,
  PackageStatus,
} from '../../types/packages';
import type { ParsedAwbResult } from '../../utils/awbValidator';
import type { ZebraDraftTarget } from '../zebra/useZebraState';
import type { ProcessScanOutcome } from './scanHandler';
import { ScanTab } from './ScanTab';

const BufferTab = lazy(() => import('./buffer/BufferTab').then((m) => ({ default: m.BufferTab })));
const DatabaseTab = lazy(() => import('./DatabaseTab').then((m) => ({ default: m.DatabaseTab })));
const ReportTab = lazy(() => import('./report/ReportTab').then((m) => ({ default: m.ReportTab })));
const T1Tab = lazy(() => import('./t1/T1Tab').then((m) => ({ default: m.T1Tab })));

function TabLoadingFallback() {
  return (
    <div className="rounded-2xl bg-[#141920] border border-[#26303D] p-6 text-center text-[13px] text-[#8896AA]">
      Ładowanie modułu...
    </div>
  );
}

interface PaczkiTabRouterProps {
  activeTab: PaczkiTab;
  packages: PackageRecord[];
  atypicalRecords: AtypicalRecord[];
  deadLetterCount: number;
  uid: string;
  userRole: UserRole;
  operatorName: string;
  onScanSubmit: (
    items: ParsedAwbResult[],
    opts: {
      sector: PackageSector;
      multiEnabled: boolean;
      multiTotal: number;
      carrierOverride: CarrierScanMode;
      defaultStatus?: PackageStatus;
    },
  ) => Promise<ProcessScanOutcome>;
  onQuickIssueSector: (pkg: PackageRecord, targetSector: PackageSector) => Promise<PackageRecord | null>;
  onCompleteMultiPack: (pkg: PackageRecord) => Promise<PackageRecord | null>;
  onUndoLast: () => Promise<void>;
  onAssignSector: (ids: string[], sector: PackageSector) => Promise<void>;
  onBulkIssueSector: (ids: string[], sector: PackageSector) => Promise<void>;
  onAssignStatus: (ids: string[], status: PackageStatus) => Promise<void>;
  onDeletePackages: (ids: string[]) => Promise<void>;
  onOpenZebra: (target: ZebraDraftTarget) => void;
  onClearAll: () => Promise<void>;
  onBatchUpsertPackages: (items: PackageUpsertInput[]) => Promise<void>;
  onUpsertAtypical: (input: AtypicalUpsertInput) => Promise<void>;
  onBatchUpsertAtypical: (items: AtypicalUpsertInput[]) => Promise<void>;
  onDeleteAtypical: (id: string) => Promise<void>;
  onOpenDeadLetters: () => void;
  onOpenShiftHandover?: () => void;
  onNotify: (kind: ToastMessage['kind'], text: string) => void;
}

export function PaczkiTabRouter({
  activeTab,
  packages,
  atypicalRecords,
  deadLetterCount,
  uid,
  userRole,
  operatorName,
  onScanSubmit,
  onQuickIssueSector,
  onCompleteMultiPack,
  onUndoLast,
  onAssignSector,
  onBulkIssueSector,
  onAssignStatus,
  onDeletePackages,
  onOpenZebra,
  onClearAll,
  onBatchUpsertPackages,
  onUpsertAtypical,
  onBatchUpsertAtypical,
  onDeleteAtypical,
  onOpenDeadLetters,
  onOpenShiftHandover,
  onNotify,
}: PaczkiTabRouterProps) {
  if (activeTab === 'SKANUJ') {
    return (
      <div key="SKANUJ" className="scan-fade-in">
        <ScanTab
          packages={packages}
          onScanSubmit={onScanSubmit}
          onQuickIssueSector={onQuickIssueSector}
          onCompleteMultiPack={onCompleteMultiPack}
          onUndoLast={onUndoLast}
          onNotify={onNotify}
        />
      </div>
    );
  }
  return (
    <Suspense fallback={<TabLoadingFallback />}>
      <div key={activeTab} className="scan-fade-in">
        {activeTab === 'BAZA' ? (
          <DatabaseTab
            packages={packages}
            uid={uid}
            userRole={userRole}
            operatorName={operatorName}
            onAssignSector={onAssignSector}
            onBulkIssueSector={onBulkIssueSector}
            onAssignStatus={onAssignStatus}
            onDeletePackages={onDeletePackages}
            onImportPackages={onBatchUpsertPackages}
            onOpenZebra={onOpenZebra}
            onClearAll={onClearAll}
            onNotify={onNotify}
          />
        ) : activeTab === 'BUFOR' ? (
          <BufferTab
            packages={packages}
            uid={uid}
            operatorName={operatorName}
            onCommit={onBatchUpsertPackages}
            onNotify={onNotify}
          />
        ) : activeTab === 'T1_MRN' ? (
          <T1Tab
            records={atypicalRecords}
            uid={uid}
            userRole={userRole}
            operatorName={operatorName}
            onSave={onUpsertAtypical}
            onBatchSave={onBatchUpsertAtypical}
            onDelete={onDeleteAtypical}
            onNotify={onNotify}
          />
        ) : (
          <ReportTab
            packages={packages}
            atypicalRecords={atypicalRecords}
            deadLetterCount={deadLetterCount}
            uid={uid}
            operatorName={operatorName}
            onImportPackages={onBatchUpsertPackages}
            onImportAtypical={onBatchUpsertAtypical}
            onOpenDeadLetters={onOpenDeadLetters}
            onOpenShiftHandover={onOpenShiftHandover}
            onNotify={onNotify}
          />
        )}
      </div>
    </Suspense>
  );
}
