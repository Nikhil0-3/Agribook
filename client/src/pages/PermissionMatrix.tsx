import React, { useMemo } from 'react';
import { Check, Minus, Shield } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { usePermissionMatrix } from '../api/authUsers';
import { PageHeader } from '../components/layout/PageHeader';
import { Badge, Card, Table, type TableColumn } from '../components/ui';
import { ALL_CAPABILITIES, ROLE_PERMISSIONS, type Capability, type UserRole } from '../lib/permissions';

interface MatrixRow {
  id: string;
  capability: Capability;
  roles: Record<UserRole, boolean>;
}

const DISPLAY_ROLES: readonly UserRole[] = ['owner', 'partner', 'worker', 'superadmin'];

export default function PermissionMatrix() {
  const { t } = useTranslation();
  const { data } = usePermissionMatrix();

  const rows = useMemo<MatrixRow[]>(() => {
    const capList = data?.capabilities?.length ? data.capabilities : ALL_CAPABILITIES;
    const roleMap = data?.roles ?? ROLE_PERMISSIONS;
    return capList.map((capability) => ({
      id: capability,
      capability,
      roles: {
        owner: (roleMap.owner ?? ROLE_PERMISSIONS.owner).includes(capability),
        manager: (roleMap.manager ?? ROLE_PERMISSIONS.manager).includes(capability),
        partner: (roleMap.partner ?? ROLE_PERMISSIONS.partner).includes(capability),
        worker: (roleMap.worker ?? ROLE_PERMISSIONS.worker).includes(capability),
        superadmin: (roleMap.superadmin ?? ROLE_PERMISSIONS.superadmin).includes(capability)
      }
    }));
  }, [data]);

  const columns = useMemo<TableColumn<MatrixRow>[]>(
    () => [
      {
        key: 'capability',
        header: t('permissionsPage.capabilityCol'),
        render: (r) => <span className="font-mono text-xs font-semibold text-ink-900">{r.capability}</span>
      },
      ...DISPLAY_ROLES.map(
        (role): TableColumn<MatrixRow> => ({
          key: role,
          header: t(`permissionsPage.roles.${role}`),
          align: 'right',
          render: (r) =>
            r.roles[role] ? (
              <span
                className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-brand-50 text-brand-700"
                aria-label={t('permissionsPage.allowedLabel')}
              >
                <Check className="w-4 h-4" aria-hidden="true" />
              </span>
            ) : (
              <span
                className="inline-flex items-center justify-center w-6 h-6 text-ink-300"
                aria-label={t('permissionsPage.deniedLabel')}
              >
                <Minus className="w-4 h-4" aria-hidden="true" />
              </span>
            )
        })
      )
    ],
    [t]
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('permissionsPage.title')}
        subtitle={t('permissionsPage.subtitle')}
        action={
          <Badge tone="success">
            <span className="inline-flex items-center gap-1">
              <Shield className="w-3.5 h-3.5" aria-hidden="true" />
              {rows.length}
            </span>
          </Badge>
        }
      />

      <Card className="p-0 overflow-hidden">
        <Table columns={columns} rows={rows} rowKey={(r) => r.id} />
      </Card>
    </div>
  );
}
