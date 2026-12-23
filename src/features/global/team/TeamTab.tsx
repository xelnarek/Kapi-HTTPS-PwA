import { useState } from 'react';
import type { UserRole } from '../../../config/roles';
import { DiagnosticsPanel } from './DiagnosticsPanel';
import { LocalTeamPanel } from './LocalTeamPanel';
import { TeamAuditLogPanel } from './TeamAuditLogPanel';
import { TeamRolesPanel } from './TeamRolesPanel';
import { FirebaseWmsAccountsPanel } from './FirebaseWmsAccountsPanel';

type TeamSubTab = 'ROLES' | 'ACCOUNTS' | 'LOG' | 'DIAG';

const SUB_TABS: ReadonlyArray<{ id: TeamSubTab; label: string }> = [
  { id: 'ROLES', label: 'Zespół i role' },
  { id: 'ACCOUNTS', label: 'Konta WMS' },
  { id: 'LOG', label: 'Log operacji' },
  { id: 'DIAG', label: 'Diagnostyka' },
];

interface TeamTabProps {
  repoMode: 'MOCK' | 'FIREBASE';
  authProvider?: 'LOCAL_PASS' | 'FIREBASE' | 'MOCK';
  actorUid: string;
  userRole: UserRole;
  pendingOutboxCount: number;
  deadLetterCount: number;
  zebraOnline: boolean;
  zebraQueuedCount: number;
  updateAvailable: boolean;
  onSwitchMockRole?: (role: UserRole) => void;
  onOpenDeadLetters: () => void;
  onCheckSwUpdate: () => void;
  onToast: (msg: string, tone?: 'info' | 'warning' | 'danger') => void;
}

export function TeamTab(props: TeamTabProps) {
  const [subTab, setSubTab] = useState<TeamSubTab>('ROLES');

  return (
    <div className="space-y-3.5 pb-4">
      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Zakładki Zespół i log">
        {SUB_TABS.map((t) => {
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSubTab(t.id)}
              className={`min-h-[40px] px-3 rounded-xl border text-[13px] font-semibold transition-colors ${
                active
                  ? 'bg-[#1B222C] border-[#6B9EC8] text-[#E3E8EF]'
                  : 'bg-[#141920] border-[#26303D] text-[#97A3B4] hover:text-[#E3E8EF]'
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {subTab === 'ROLES' && (
        props.authProvider === 'LOCAL_PASS' ? (
          <LocalTeamPanel
            actorUid={props.actorUid}
            userRole={props.userRole}
            onToast={props.onToast}
          />
        ) : (
          <TeamRolesPanel
            repoMode={props.repoMode}
            actorUid={props.actorUid}
            userRole={props.userRole}
            onSwitchMockRole={props.repoMode === 'MOCK' ? props.onSwitchMockRole : undefined}
            onToast={props.onToast}
          />
        )
      )}

      {subTab === 'ACCOUNTS' && props.authProvider === 'FIREBASE' && (
        <FirebaseWmsAccountsPanel
          actorUid={props.actorUid}
          userRole={props.userRole}
          onToast={props.onToast}
        />
      )}

      {subTab === 'LOG' && (
        <TeamAuditLogPanel
          repoMode={props.repoMode}
          userRole={props.userRole}
          onToast={props.onToast}
        />
      )}

      {subTab === 'DIAG' && (
        <DiagnosticsPanel
          repoMode={props.repoMode}
          pendingOutboxCount={props.pendingOutboxCount}
          deadLetterCount={props.deadLetterCount}
          zebraOnline={props.zebraOnline}
          zebraQueuedCount={props.zebraQueuedCount}
          updateAvailable={props.updateAvailable}
          onOpenDeadLetters={props.onOpenDeadLetters}
          onCheckSwUpdate={props.onCheckSwUpdate}
          onToast={props.onToast}
        />
      )}
    </div>
  );
}
