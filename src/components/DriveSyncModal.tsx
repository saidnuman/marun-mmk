import { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  CloudUpload,
  ExternalLink,
  Folder,
  KeyRound,
  Link2,
  RefreshCw,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import { saveAppSetting } from '../lib/api';
import {
  DriveApiError,
  clearDriveAccessToken,
  extractDriveFolderId,
  getTermShortCode,
  syncAllToGoogleDrive,
  type DriveSyncLogItem,
} from '../lib/googleDrive';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import type { AcademicTerm, FormerMember, Member, Team } from '../types/database';
import {
  ReportErrorToFounderModal,
  type FounderErrorReportPayload,
} from './ReportErrorToFounderModal';

interface DriveSyncModalProps {
  activeTerm: AcademicTerm | null;
  teams: Team[];
  allMembers: Member[];
  formerMembers: FormerMember[];
  initialFolderId: string;
  onClose: () => void;
  onFolderSaved?: (folderId: string) => void;
  onSyncComplete: () => Promise<void>;
}

export function DriveSyncModal({
  activeTerm,
  teams,
  allMembers,
  formerMembers,
  initialFolderId,
  onClose,
  onFolderSaved,
  onSyncComplete,
}: DriveSyncModalProps) {
  const { profile } = useAuth();
  const { showToast } = useToast();

  // Yalnızca Tam Yetkili Süper Admin (Kurucu hariç) "Hatayı Kurucu Admine İlet" butonunu görebilir
  const canReportToFounder =
    Boolean(profile?.can_manage_admins) &&
    !profile?.is_founder &&
    (profile?.email ?? '').toLowerCase() !== 'saidnumancaliskan1@gmail.com';

  const [folderInput, setFolderInput] = useState(initialFolderId);
  const [savingFolder, setSavingFolder] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [logs, setLogs] = useState<DriveSyncLogItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [needsReauth, setNeedsReauth] = useState(false);
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [reportedToFounder, setReportedToFounder] = useState(false);

  const normalizedFolderId = extractDriveFolderId(folderInput);

  const fileLogs = useMemo(() => logs.filter((l) => l.kind === 'file'), [logs]);
  const failedFileLogs = useMemo(() => fileLogs.filter((l) => l.action === 'error'), [fileLogs]);
  const recreatedCount = useMemo(
    () => fileLogs.filter((l) => l.action === 'recreated').length,
    [fileLogs],
  );
  const relinkedCount = useMemo(
    () => fileLogs.filter((l) => l.action === 'relinked').length,
    [fileLogs],
  );
  const successFileCount = fileLogs.length - failedFileLogs.length;

  const hasAnyError = Boolean(error) || failedFileLogs.length > 0;

  const errorReportPayload = useMemo<FounderErrorReportPayload>(() => {
    return {
      operation: 'Google Drive Güncelle (.xlsx)',
      termLabel: activeTerm?.label,
      errorMessage: error || undefined,
      failedItems: failedFileLogs.map((f) => ({
        label: f.label,
        fileName: f.fileName,
        message: f.message || 'Bilinmeyen hata',
      })),
    };
  }, [activeTerm?.label, error, failedFileLogs]);

  const handleSaveFolder = async () => {
    try {
      setSavingFolder(true);
      const cleanId = extractDriveFolderId(folderInput);
      setFolderInput(cleanId);
      await saveAppSetting('drive_folder_id', cleanId);
      onFolderSaved?.(cleanId);
      showToast('Ana Google Drive klasör ID kaydedildi.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Klasör ID kaydedilemedi.', 'error');
    } finally {
      setSavingFolder(false);
    }
  };

  const runSync = async (options?: { onlyTaskKeys?: string[]; forceReauth?: boolean }) => {
    if (!activeTerm) {
      setError('Aktif dönem kaydı bulunamadı. Lütfen veritabanı geçişlerini kontrol edin.');
      return;
    }

    const isSelectiveRetry = Boolean(options?.onlyTaskKeys && options.onlyTaskKeys.length > 0);

    try {
      setSyncing(true);
      setError(null);
      setNeedsReauth(false);
      setReportedToFounder(false);

      if (!isSelectiveRetry) {
        setLogs([]);
      }

      const cleanId = extractDriveFolderId(folderInput);
      setFolderInput(cleanId);
      if (cleanId !== extractDriveFolderId(initialFolderId)) {
        await saveAppSetting('drive_folder_id', cleanId);
        onFolderSaved?.(cleanId);
      }

      if (options?.forceReauth) {
        clearDriveAccessToken();
      }

      const result = await syncAllToGoogleDrive({
        activeTerm,
        teams,
        allMembers,
        formerMembers,
        rootDriveFolderId: cleanId,
        forceReauth: options?.forceReauth,
        onlyTaskKeys: options?.onlyTaskKeys,
        onProgress: (item) => {
          setLogs((prev) => {
            if (!isSelectiveRetry) return [...prev, item];
            const idx = prev.findIndex((p) => p.taskKey === item.taskKey);
            if (idx >= 0) {
              const next = [...prev];
              next[idx] = item;
              return next;
            }
            return [...prev, item];
          });
        },
      });

      const hasAuthErr = result.some((r) => r.isAuthError);
      if (hasAuthErr) {
        setNeedsReauth(true);
      }

      const resultFileErrors = result.filter((r) => r.kind === 'file' && r.action === 'error').length;
      await onSyncComplete();

      if (resultFileErrors === 0) {
        showToast(
          isSelectiveRetry
            ? 'Hatalı dosyaların tamamı başarıyla onarıldı ve güncellendi.'
            : `Google Drive (${activeTerm.label} klasörü) güncellendi.`,
          'success',
        );
      } else {
        showToast(`Drive senkronizasyonu tamamlandı (${resultFileErrors} hatalı dosya).`, 'error');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Drive senkronizasyonu başarısız.';
      setError(msg);
      if (err instanceof DriveApiError && err.isAuthError) {
        setNeedsReauth(true);
      }
      showToast(msg, 'error');
    } finally {
      setSyncing(false);
    }
  };

  const handleRetryFailed = () => {
    const failedKeys = failedFileLogs.map((l) => l.taskKey);
    if (failedKeys.length === 0) return;
    void runSync({ onlyTaskKeys: failedKeys, forceReauth: needsReauth });
  };

  const renderStatusBadge = (action: DriveSyncLogItem['action']) => {
    switch (action) {
      case 'updated':
        return (
          <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300">
            Güncellendi
          </span>
        );
      case 'relinked':
        return (
          <span className="shrink-0 rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-semibold text-sky-700 dark:bg-sky-950/70 dark:text-sky-300">
            Yeniden bağlandı
          </span>
        );
      case 'recreated':
        return (
          <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
            Yeniden oluşturuldu
          </span>
        );
      case 'error':
        return (
          <span className="shrink-0 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-700 dark:bg-rose-950/70 dark:text-rose-300">
            Hata
          </span>
        );
    }
  };

  const renderStatusIcon = (action: DriveSyncLogItem['action']) => {
    switch (action) {
      case 'updated':
        return <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400 mt-0.5" />;
      case 'relinked':
        return <Link2 className="h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400 mt-0.5" />;
      case 'recreated':
        return <Sparkles className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />;
      case 'error':
        return <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400 mt-0.5" />;
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[1px]">
      <div className="w-full max-w-xl rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900 max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <CloudUpload className="h-5 w-5 text-sky-600 dark:text-sky-400" />
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Google Drive Güncelle (.xlsx)
              </h2>
              {activeTerm && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Aktif Dönem Alt Klasörü: <span className="font-semibold">{activeTerm.label}</span>
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            disabled={syncing}
            onClick={onClose}
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="overflow-y-auto p-5 space-y-4">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300 space-y-1">
            <p>
              • Uygulama, yalnızca burada tanımlanan MMK ana klasörü ve onun altındaki dönem/takım klasörleri
              içinde okuma ve güncelleme yapar; Drive'ınızdaki diğer dosya ve klasörlere dokunmaz.
            </p>
            <p>
              • Dönem klasörü (<code className="font-semibold">{activeTerm?.label ?? 'YYYY-YYYY'}/</code>) içinde:{' '}
              <code className="font-semibold">
                MMK_TAKIMLAR_{activeTerm ? getTermShortCode(activeTerm.label) : '26_27'}_&lt;ek&gt;.xlsx
              </code>{' '}
              ve çok sayfalı{' '}
              <code className="font-semibold">eski_uyeler_tumdonem_&lt;ek&gt;.xlsx</code> oluşturulur/güncellenir.
            </p>
            <p>
              • Takım dosyaları{' '}
              <code className="font-semibold">{activeTerm?.label ?? 'YYYY-YYYY'}/Takimlar/</code> alt klasöründe
              güncellenir. Silinen veya çöpe atılan klasör/dosyalar otomatik onarılır.
            </p>
          </div>

          {activeTerm?.drive_folder_id && (
            <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50/70 px-3.5 py-2 text-xs text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
              <span>
                <strong>{activeTerm.label}</strong> dönem alt klasörü bağlı.
              </span>
              <a
                href={`https://drive.google.com/drive/folders/${activeTerm.drive_folder_id}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-semibold underline"
              >
                Klasörü Aç <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Ana Google Drive Klasör Linki veya ID (Opsiyonel)
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Folder className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={folderInput}
                  onChange={(e) => setFolderInput(e.target.value)}
                  disabled={syncing}
                  placeholder="Tam Drive klasör URL'si veya klasör ID yapıştırın"
                  className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>
              <button
                type="button"
                disabled={savingFolder || syncing}
                onClick={() => void handleSaveFolder()}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
              >
                {savingFolder ? '...' : 'Kaydet'}
              </button>
            </div>
            {folderInput.trim() && folderInput.trim() !== normalizedFolderId && (
              <p className="mt-1 text-[11px] text-sky-600 dark:text-sky-400">
                Ayıklanan saf klasör ID: <code className="font-mono font-semibold">{normalizedFolderId}</code>
              </p>
            )}
          </div>

          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300 space-y-2">
              <div className="flex items-start gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
              {needsReauth && (
                <button
                  type="button"
                  disabled={syncing}
                  onClick={() => void runSync({ forceReauth: true })}
                  className="inline-flex items-center gap-1.5 rounded-md bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-50 cursor-pointer"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  Google Drive Yeniden Yetkilendir
                </button>
              )}
            </div>
          )}

          {logs.length > 0 && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-700 dark:text-slate-300">
                  {fileLogs.length > 0
                    ? `${successFileCount}/${fileLogs.length} dosya başarılı` +
                      (recreatedCount > 0 || relinkedCount > 0
                        ? ` (${[
                            recreatedCount > 0 ? `${recreatedCount} yeniden oluşturuldu` : null,
                            relinkedCount > 0 ? `${relinkedCount} yeniden bağlandı` : null,
                          ]
                            .filter(Boolean)
                            .join(', ')})`
                        : '') +
                      (failedFileLogs.length > 0 ? `, ${failedFileLogs.length} hatalı` : '')
                    : `İlerleme Özeti (${logs.length} işlem)`}
                </span>

                {!syncing && failedFileLogs.length > 0 && (
                  <button
                    type="button"
                    onClick={handleRetryFailed}
                    className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300 dark:hover:bg-amber-900/60 cursor-pointer"
                  >
                    <RefreshCw className="h-3 w-3" />
                    Hatalı Dosyaları Tekrar Dene ({failedFileLogs.length})
                  </button>
                )}
              </div>

              <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-200 dark:border-slate-800 dark:divide-slate-800">
                {logs.map((l, idx) => (
                  <div key={`${l.taskKey}-${idx}`} className="flex items-start gap-2 px-3 py-2 text-xs">
                    {renderStatusIcon(l.action)}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-slate-900 dark:text-white truncate">{l.label}</span>
                        {renderStatusBadge(l.action)}
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{l.fileName}</p>
                      {l.message && (
                        <p className="text-[11px] text-rose-600 dark:text-rose-400 mt-0.5 leading-snug">
                          {l.message}
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Yalnızca Tam Yetkili Süper Adminler için (Kurucu hariç) Hatayı Kurucu Admine İlet */}
          {!syncing && hasAnyError && canReportToFounder && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/80 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <span>Çözülemeyen bir hata mı var? Hata özetini Kurucu Admine iletebilirsiniz.</span>
              </div>
              <button
                type="button"
                disabled={reportedToFounder}
                onClick={() => setReportModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-500 disabled:opacity-60 disabled:cursor-default cursor-pointer"
              >
                <Send className="h-3.5 w-3.5" />
                {reportedToFounder ? 'Kurucu Admine İletildi' : 'Hatayı Kurucu Admine İlet'}
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <button
            type="button"
            disabled={syncing}
            onClick={onClose}
            className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
          >
            Kapat
          </button>
          {!syncing && failedFileLogs.length > 0 && (
            <button
              type="button"
              onClick={handleRetryFailed}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Hatalı Dosyaları Tekrar Dene
            </button>
          )}
          <button
            type="button"
            disabled={syncing || !activeTerm}
            onClick={() => void runSync()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500 cursor-pointer"
          >
            <CloudUpload className="h-4 w-4" />
            {syncing ? 'Drive Güncelleniyor...' : `Drive'ı Güncelle (${teams.length + 2} Dosya)`}
          </button>
        </div>
      </div>

      {reportModalOpen && (
        <ReportErrorToFounderModal
          payload={errorReportPayload}
          onClose={() => setReportModalOpen(false)}
          onSent={() => setReportedToFounder(true)}
        />
      )}
    </div>
  );
}
