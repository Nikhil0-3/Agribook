import { useMemo, useState } from 'react';
import { enumLabel } from '../lib/enums';
import { pickLocalizedName } from '../lib/localizedNames';
import { Edit3, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  useAdminMasters,
  useCreateMasterCrop,
  useUpdateMasterCategory,
  useUpdateMasterCrop,
  type AdminMasterCategory,
  type AdminMasterCrop
} from '../api/admin';
import {
  Badge,
  Button,
  Card,
  Input,
  Modal,
  Select,
  Table,
  Tabs,
  notify,
  type TabItem,
  type TableColumn
} from '../components/ui';

export default function AdminMasters() {
  const { t } = useTranslation();
  const { data: masters, isLoading } = useAdminMasters();
  const createCrop = useCreateMasterCrop();
  const updateCrop = useUpdateMasterCrop();
  const updateCategory = useUpdateMasterCategory();

  const [tab, setTab] = useState<'crops' | 'categories'>('crops');

  // Crop edit/create modal
  const [cropModalOpen, setCropModalOpen] = useState(false);
  const [editingCrop, setEditingCrop] = useState<AdminMasterCrop | null>(null);
  const [cropName, setCropName] = useState('');
  const [cropMrName, setCropMrName] = useState('');
  const [cropHiName, setCropHiName] = useState('');
  const [cropMode, setCropMode] = useState<'batch' | 'orchard'>('batch');
  const [cropUnit, setCropUnit] = useState<'kg' | 'quintal' | 'dozen' | 'tonne'>('kg');
  const [cropDays, setCropDays] = useState('90');

  // Category edit modal
  const [editingCat, setEditingCat] = useState<AdminMasterCategory | null>(null);
  const [catMrName, setCatMrName] = useState('');
  const [catHiName, setCatHiName] = useState('');
  const [catFarmerPct, setCatFarmerPct] = useState('50');
  const [catPartnerPct, setCatPartnerPct] = useState('50');

  const tabs: TabItem[] = [
    { value: 'crops', label: t('adminApp.mastersCrops'), count: masters?.crops.length ?? 0 },
    {
      value: 'categories',
      label: t('adminApp.mastersCategories'),
      count: masters?.categories.length ?? 0
    }
  ];

  const openCropModal = (crop?: AdminMasterCrop) => {
    if (crop) {
      setEditingCrop(crop);
      setCropName(crop.name);
      setCropMrName(crop.names?.mr ?? '');
      setCropHiName(crop.names?.hi ?? '');
      setCropMode(crop.default_mode);
      setCropUnit(crop.sale_unit);
      setCropDays(String(crop.typical_days));
    } else {
      setEditingCrop(null);
      setCropName('');
      setCropMrName('');
      setCropHiName('');
      setCropMode('batch');
      setCropUnit('kg');
      setCropDays('90');
    }
    setCropModalOpen(true);
  };

  const handleSaveCrop = async () => {
    try {
      const cleanName = cropName.trim();
      const namesPayload = {
        en: cleanName,
        mr: cropMrName.trim(),
        hi: cropHiName.trim()
      };
      if (editingCrop) {
        await updateCrop.mutateAsync({
          id: editingCrop.id,
          patch: {
            name: cleanName,
            names: namesPayload,
            default_mode: cropMode,
            sale_unit: cropUnit,
            typical_days: Number(cropDays) || 90
          }
        });
      } else {
        await createCrop.mutateAsync({
          name: cleanName,
          names: namesPayload,
          default_mode: cropMode,
          sale_unit: cropUnit,
          is_perennial: cropMode === 'orchard',
          typical_days: Number(cropDays) || 90
        });
      }
      notify.success(t('adminApp.masterSavedMsg'));
      setCropModalOpen(false);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : t('plots.loadError'));
    }
  };

  const openCatModal = (cat: AdminMasterCategory) => {
    setEditingCat(cat);
    setCatMrName(cat.names?.mr ?? '');
    setCatHiName(cat.names?.hi ?? '');
    setCatFarmerPct(String(cat.default_farmer_pct));
    setCatPartnerPct(String(cat.default_partner_pct));
  };

  const handleSaveCat = async () => {
    if (!editingCat) return;
    const fPct = Number(catFarmerPct);
    const pPct = Number(catPartnerPct);
    if (Math.abs(fPct + pPct - 100) > 0.001) {
      notify.error('Farmer % + Partner % must equal 100');
      return;
    }
    try {
      await updateCategory.mutateAsync({
        id: editingCat.id,
        patch: {
          names: {
            en: editingCat.names?.en || editingCat.name,
            mr: catMrName.trim(),
            hi: catHiName.trim()
          },
          default_farmer_pct: fPct,
          default_partner_pct: pPct
        }
      });
      notify.success(t('adminApp.masterSavedMsg'));
      setEditingCat(null);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : t('plots.loadError'));
    }
  };

  const cropColumns = useMemo<TableColumn<AdminMasterCrop>[]>(
    () => [
      { key: 'name', header: 'Name', render: (c) => <span className="font-semibold">{c.name}</span> },
      { key: 'mr', header: 'Marathi', render: (c) => pickLocalizedName(c.names, 'mr', '—') },
      { key: 'hi', header: 'Hindi', render: (c) => c.names?.hi || '—' },
      { key: 'mode', header: 'Mode', render: (c) => <Badge tone="neutral">{enumLabel(t, 'cycleMode', c.default_mode)}</Badge> },
      { key: 'unit', header: 'Sale Unit', render: (c) => enumLabel(t, 'saleUnit', c.sale_unit) },
      {
        key: 'days',
        header: 'Typical Days',
        align: 'right',
        render: (c) => <span className="tabular-nums">{c.typical_days}</span>
      },
      {
        key: 'actions',
        header: '',
        align: 'right',
        render: (c) => (
          <Button
            variant="ghost"
            size="sm"
            leftIcon={<Edit3 className="w-3.5 h-3.5" aria-hidden="true" />}
            onClick={() => openCropModal(c)}
            className="min-h-[32px] px-2 text-xs"
          >
            Edit
          </Button>
        )
      }
    ],
    [t]
  );

  const catColumns = useMemo<TableColumn<AdminMasterCategory>[]>(
    () => [
      { key: 'name', header: 'Category', render: (c) => <span className="font-semibold">{c.name}</span> },
      { key: 'mr', header: 'Marathi', render: (c) => pickLocalizedName(c.names, 'mr', '—') },
      { key: 'hi', header: 'Hindi', render: (c) => c.names?.hi || '—' },
      {
        key: 'group',
        header: 'Group',
        render: (c) => (
          <Badge tone="neutral">
            {t(`expensesPage.groups.${c.group}`, { defaultValue: c.group })}
          </Badge>
        )
      },
      {
        key: 'split',
        header: 'Default Split (F/P)',
        align: 'right',
        render: (c) => (
          <span className="tabular-nums font-medium">
            {c.default_farmer_pct}% / {c.default_partner_pct}%
          </span>
        )
      },
      {
        key: 'actions',
        header: '',
        align: 'right',
        render: (c) => (
          <Button
            variant="ghost"
            size="sm"
            leftIcon={<Edit3 className="w-3.5 h-3.5" aria-hidden="true" />}
            onClick={() => openCatModal(c)}
            className="min-h-[32px] px-2 text-xs"
          >
            Edit
          </Button>
        )
      }
    ],
    [t]
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-xl font-bold text-ink-900">{t('adminApp.nav.masters')}</h1>
        {tab === 'crops' ? (
          <Button
            variant="primary"
            size="sm"
            leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
            onClick={() => openCropModal()}
          >
            {t('adminApp.addCropBtn')}
          </Button>
        ) : null}
      </div>

      <Tabs
        items={tabs}
        value={tab}
        onChange={(v) => setTab(v as 'crops' | 'categories')}
        ariaLabel={t('adminApp.nav.masters')}
      />

      {isLoading ? (
        <Card className="h-64 animate-pulse bg-sand-100" />
      ) : tab === 'crops' ? (
        <Table columns={cropColumns} rows={masters?.crops ?? []} rowKey={(c) => c.id} />
      ) : (
        <Table columns={catColumns} rows={masters?.categories ?? []} rowKey={(c) => c.id} />
      )}

      <Modal
        open={cropModalOpen}
        onClose={() => setCropModalOpen(false)}
        title={editingCrop ? 'Edit Crop Master' : 'Add Crop Master'}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setCropModalOpen(false)}>
              {t('ui.cancel')}
            </Button>
            <Button
              variant="primary"
              loading={createCrop.isPending || updateCrop.isPending}
              onClick={() => void handleSaveCrop()}
            >
              Save
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Input label="Name (English)" value={cropName} onChange={(e) => setCropName(e.target.value)} />
          <Input
            label="Marathi Name (मराठी)"
            value={cropMrName}
            onChange={(e) => setCropMrName(e.target.value)}
          />
          <Input
            label="Hindi Name (हिंदी)"
            value={cropHiName}
            onChange={(e) => setCropHiName(e.target.value)}
          />
          <Select
            label="Mode"
            value={cropMode}
            onChange={(e) => setCropMode(e.target.value as 'batch' | 'orchard')}
            options={[
              { value: 'batch', label: 'Batch' },
              { value: 'orchard', label: 'Orchard' }
            ]}
          />
          <Select
            label="Sale Unit"
            value={cropUnit}
            onChange={(e) =>
              setCropUnit(e.target.value as 'kg' | 'quintal' | 'dozen' | 'tonne')
            }
            options={[
              { value: 'kg', label: 'kg' },
              { value: 'quintal', label: 'quintal' },
              { value: 'dozen', label: 'dozen' },
              { value: 'tonne', label: 'tonne' }
            ]}
          />
          <Input
            label="Typical Days"
            type="number"
            value={cropDays}
            onChange={(e) => setCropDays(e.target.value)}
          />
        </div>
      </Modal>

      <Modal
        open={Boolean(editingCat)}
        onClose={() => setEditingCat(null)}
        title={editingCat ? `Edit Category: ${editingCat.name}` : ''}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditingCat(null)}>
              {t('ui.cancel')}
            </Button>
            <Button
              variant="primary"
              loading={updateCategory.isPending}
              onClick={() => void handleSaveCat()}
            >
              Save
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Input
            label="Marathi Name (मराठी)"
            value={catMrName}
            onChange={(e) => setCatMrName(e.target.value)}
          />
          <Input
            label="Hindi Name (हिंदी)"
            value={catHiName}
            onChange={(e) => setCatHiName(e.target.value)}
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Farmer %"
              type="number"
              value={catFarmerPct}
              onChange={(e) => {
                const v = e.target.value;
                setCatFarmerPct(v);
                const num = Number(v);
                if (Number.isFinite(num)) setCatPartnerPct(String(Math.max(0, 100 - num)));
              }}
            />
            <Input
              label="Partner %"
              type="number"
              value={catPartnerPct}
              onChange={(e) => setCatPartnerPct(e.target.value)}
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}
