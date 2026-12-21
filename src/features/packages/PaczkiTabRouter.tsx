import type { ToastMessage } from '../../components/ToastBanner';
import type { UserRole } from '../../config/roles';
import type { AtypicalUpsertInput, PackageUpsertInput } from '../../services/repository';
import type { PaczkiTab } from '../../types/auth';
import type {
  AtypicalRecord,
  PackageCarrier,
  PackageRecord,
  PackageSector,
  PackageStatus,
} from '../../types/packages';
import type { ParsedAwbResult } from '../../utils/awbValidator';
import type { FeedbackKind } from '../../utils/feedback';
import type { ZebraDraftTarget } from '../zebra/useZebraState';
import { BufferTab } from './buffer/BufferTab';
import { DatabaseTab } from './DatabaseTab';
import { ReportTab } from './report/ReportTab';
import { ScanTab } from './ScanTab';
import { T1Tab } from './t1/T1Tab';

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
      carrierOverride: PackageCarrier | 'ALL';
      defaultStatus?: PackageStatus;
    },
  ) => Promise<FeedbackKind>;
  onUndoLast: () => Promise<void>;
  onAssignSector: (ids: string[], sector: PackageSector) => Promise<void>;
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
  onUndoLast,
  onAssignSector,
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
      <ScanTab
        packages={packages}
        onScanSubmit={onScanSubmit}
        onUndoLast={onUndoLast}
        onNotify={onNotify}
      />
    );
  }
  if (activeTab === 'BAZA') {
    return (
      <DatabaseTab
        packages={packages}
        uid={uid}
        userRole={userRole}
        operatorName={operatorName}
        onAssignSector={onAssignSector}
        onAssignStatus={onAssignStatus}
        onDeletePackages={onDeletePackages}
        onImportPackages={onBatchUpsertPackages}
        onOpenZebra={onOpenZebra}
        onClearAll={onClearAll}
        onNotify={onNotify}
      />
    );
  }
  if (activeTab === 'BUFOR') {
    return (
      <BufferTab
        packages={packages}
        uid={uid}
        operatorName={operatorName}
        onCommit={onBatchUpsertPackages}
        onNotify={onNotify}
      />
    );
  }
  if (activeTab === 'T1_MRN') {
    return (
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
    );
  }
  return (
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
  );
}
