import { useState } from 'react';
import { CloudUpload, CheckCircle2, PlusCircle, AlertCircle, X, Folder, ExternalLink } from 'lucide-react';
import { saveAppSetting } from '../lib/api';
import {
  extractDriveFolderId,
  getTermShortCode,
  syncAllToGoogleDrive,
  type DriveSyncLogItem,
} from '../lib/googleDrive';
import { useToast } from '../contexts/ToastContext';
import type { AcademicTerm, FormerMember, Member, Team } from '../types/database';

interface DriveSyncModalProps {
  activeTerm: AcademicTerm | null;
  teams: Team[];
  allMembers: Member[];
  formerMembers: FormerMember[];
  initialFolderId: string;
  onClose: () => void;
  onSyncComplete: () => Promise<void>;
}

export function DriveSyncModal({
  activeTerm,
  teams,
  allMembers,
  formerMembers,
  initialFolderId,
  onClose,
  onSyncComplete,
}: DriveSyncModalProps) {
  const { showToast } = useToast();
  const [folderInput, setFolderInput] = useState(initialFolderId);
  const [savingFolder, setSavingFolder] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [logs, setLogs] = useState<DriveSyncLogItem[]>([]);
  const [error, setError] = useState<string | null>(null);

  const normalizedFolderId = extractDriveFolderId(folderInput);

  const handleSaveFolder = async () => {
    try {
      setSavingFolder(true);
      const cleanId = extractDriveFolderId(folderInput);
      setFolderInput(cleanId);
      await saveAppSetting('drive_folder_id', cleanId);
      showToast('Ana Google Drive klasör ID kaydedildi.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Klasör ID kaydedilemedi.', 'error');
    } finally {
      setSavingFolder(false);
    }
  };

  const handleStartSync = async () => {
    if (!activeTerm) {
      setError('Aktif dönem kaydı bulunamadı. Lütfen migration_v3.sql dosyasını çalıştırdığınızdan emin olun.');
      return;
    }

    try {
      setSyncing(true);
      setError(null);
      setLogs([]);

      const cleanId = extractDriveFolderId(folderInput);
      setFolderInput(cleanId);
      if (cleanId !== extractDriveFolderId(initialFolderId)) {
        await saveAppSetting('drive_folder_id', cleanId);
      }

      const result = await syncAllToGoogleDrive({
        activeTerm,
        teams,
        allMembers,
        formerMembers,
        rootDriveFolderId: cleanId,
        onProgress: (item) => {
          setLogs((prev) => [...prev, item]);
        },
      });

      const errorCount = result.filter((r) => r.action === 'error').length;
      await onSyncComplete();

      if (errorCount === 0) {
        showToast(
          `Google Drive (${activeTerm.label} klasörü) güncellendi (${result.length} işlem).`,
          'success',
        );
      } else {
        showToast(`Drive senkronizasyonu tamamlandı (${errorCount} hatalı dosya).`, 'error');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Drive senkronizasyonu başarısız.';
      setError(msg);
      showToast(msg, 'error');
    } finally {
      setSyncing(false);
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
              • Yalnızca <code className="font-semibold">drive.file</code> izni istenir; paylaşılan klasörler
              desteklenir.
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
              <code className="font-semibold">{activeTerm?.label ?? 'YYYY-YYYY'}/Takimlar/</code> alt klasöründe{' '}
              <code className="font-semibold">
                &lt;Takim&gt;_{activeTerm ? getTermShortCode(activeTerm.label) : '26_27'}_&lt;ek&gt;.xlsx
              </code>{' '}
              olarak güncellenir.
            </p>
            <p>• Aynı dönem içinde mevcut dosyaların üzerine yazılır; eski dönem klasörlerine hiç dokunulmaz.</p>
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
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300">
              {error}
            </div>
          )}

          {logs.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                İlerleme Özeti ({logs.length} işlem)
              </div>
              <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-200 dark:border-slate-800 dark:divide-slate-800">
                {logs.map((l, idx) => (
                  <div key={`${l.fileName}-${idx}`} className="flex items-start gap-2 px-3 py-2 text-xs">
                    {l.action === 'updated' && (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400 mt-0.5" />
                    )}
                    {l.action === 'created' && (
                      <PlusCircle className="h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400 mt-0.5" />
                    )}
                    {l.action === 'error' && (
                      <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400 mt-0.5" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-slate-900 dark:text-white truncate">{l.label}</span>
                        <span
                          className={`text-[11px] font-semibold ${
                            l.action === 'updated'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : l.action === 'created'
                                ? 'text-sky-600 dark:text-sky-400'
                                : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {l.action === 'updated'
                            ? 'Güncellendi'
                            : l.action === 'created'
                              ? 'Oluşturuldu'
                              : 'Hata'}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{l.fileName}</p>
                      {l.message && <p className="text-[11px] text-rose-600 dark:text-rose-400 mt-0.5">{l.message}</p>}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <button
            type="button"
            disabled={syncing}
            onClick={onClose}
            className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Kapat
          </button>
          <button
            type="button"
            disabled={syncing || !activeTerm}
            onClick={() => void handleStartSync()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500 cursor-pointer"
          >
            <CloudUpload className="h-4 w-4" />
            {syncing ? 'Drive Güncelleniyor...' : `Drive'ı Güncelle (${teams.length + 2} Dosya)`}
          </button>
        </div>
      </div>
    </div>
  );
}
