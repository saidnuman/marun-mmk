import { useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  InputAdornment,
  LinearProgress,
  Link,
  List,
  ListItem,
  ListItemIcon,
  ListItemText,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import AutoAwesomeOutlinedIcon from '@mui/icons-material/AutoAwesomeOutlined';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutlined';
import CloseIcon from '@mui/icons-material/Close';
import CloudUploadOutlinedIcon from '@mui/icons-material/CloudUploadOutlined';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutlined';
import FolderOutlinedIcon from '@mui/icons-material/FolderOutlined';
import LinkIcon from '@mui/icons-material/Link';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import RefreshIcon from '@mui/icons-material/Refresh';
import SendIcon from '@mui/icons-material/Send';
import VpnKeyOutlinedIcon from '@mui/icons-material/VpnKeyOutlined';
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

  const canReportToFounder =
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
  const expectedFiles = teams.length + 2;
  const progressValue = expectedFiles > 0 ? Math.min(100, Math.round((fileLogs.length / expectedFiles) * 100)) : 0;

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
        return <Chip label="Güncellendi" color="success" variant="outlined" sx={{ height: 20, fontSize: '0.68rem' }} />;
      case 'relinked':
        return <Chip label="Yeniden bağlandı" color="info" variant="outlined" sx={{ height: 20, fontSize: '0.68rem' }} />;
      case 'recreated':
        return <Chip label="Yeniden oluşturuldu" color="warning" variant="outlined" sx={{ height: 20, fontSize: '0.68rem' }} />;
      case 'error':
        return <Chip label="Hata" color="error" variant="outlined" sx={{ height: 20, fontSize: '0.68rem' }} />;
    }
  };

  const renderStatusIcon = (action: DriveSyncLogItem['action']) => {
    switch (action) {
      case 'updated':
        return <CheckCircleOutlineIcon fontSize="small" color="success" />;
      case 'relinked':
        return <LinkIcon fontSize="small" color="info" />;
      case 'recreated':
        return <AutoAwesomeOutlinedIcon fontSize="small" color="warning" />;
      case 'error':
        return <ErrorOutlineIcon fontSize="small" color="error" />;
    }
  };

  return (
    <>
      <Dialog
        open
        onClose={() => {
          if (!syncing) onClose();
        }}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center' }}>
            <CloudUploadOutlinedIcon color="primary" />
            <Box>
              <Typography variant="subtitle1" sx={{ fontWeight: 700, lineHeight: 1.2 }}>
                Google Drive Güncelle (.xlsx)
              </Typography>
              {activeTerm && (
                <Typography variant="caption" color="text.secondary">
                  Aktif Dönem Alt Klasörü: <strong>{activeTerm.label}</strong>
                </Typography>
              )}
            </Box>
          </Stack>
          <IconButton size="small" disabled={syncing} onClick={onClose} aria-label="Kapat">
            <CloseIcon fontSize="small" />
          </IconButton>
        </DialogTitle>

        {syncing && (
          <LinearProgress
            variant={fileLogs.length > 0 ? 'determinate' : 'indeterminate'}
            value={progressValue}
          />
        )}

        <DialogContent sx={{ pt: 2.5 }}>
          <Stack spacing={2}>
            <Paper sx={{ p: 1.75, bgcolor: 'background.default' }}>
              <Stack spacing={0.75}>
                <Typography variant="caption" color="text.secondary">
                  • Uygulama, yalnızca burada tanımlanan MMK ana klasörü ve onun altındaki dönem/takım klasörleri
                  içinde okuma ve güncelleme yapar; Drive'ınızdaki diğer dosya ve klasörlere dokunmaz.
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  • Dönem klasörü (<strong>{activeTerm?.label ?? 'YYYY-YYYY'}/</strong>) içinde:{' '}
                  <strong>
                    MMK_TAKIMLAR_{activeTerm ? getTermShortCode(activeTerm.label) : '26_27'}_&lt;ek&gt;.xlsx
                  </strong>{' '}
                  ve çok sayfalı <strong>eski_uyeler_tumdonem_&lt;ek&gt;.xlsx</strong> oluşturulur/güncellenir.
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  • Takım dosyaları <strong>{activeTerm?.label ?? 'YYYY-YYYY'}/Takimlar/</strong> alt klasöründe
                  güncellenir. Silinen veya çöpe atılan klasör/dosyalar otomatik onarılır.
                </Typography>
              </Stack>
            </Paper>

            {activeTerm?.drive_folder_id && (
              <Alert
                severity="success"
                variant="outlined"
                action={
                  <Link
                    href={`https://drive.google.com/drive/folders/${activeTerm.drive_folder_id}`}
                    target="_blank"
                    rel="noreferrer"
                    underline="hover"
                    sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, fontSize: '0.75rem', fontWeight: 600 }}
                  >
                    Klasörü Aç <OpenInNewIcon sx={{ fontSize: 14 }} />
                  </Link>
                }
              >
                <Typography variant="caption">
                  <strong>{activeTerm.label}</strong> dönem alt klasörü bağlı.
                </Typography>
              </Alert>
            )}

            <Box>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
                <TextField
                  label="Ana Google Drive Klasör Linki veya ID (Opsiyonel)"
                  fullWidth
                  value={folderInput}
                  onChange={(e) => setFolderInput(e.target.value)}
                  disabled={syncing}
                  placeholder="Tam Drive klasör URL'si veya klasör ID yapıştırın"
                  slotProps={{
                    input: {
                      startAdornment: (
                        <InputAdornment position="start">
                          <FolderOutlinedIcon fontSize="small" color="action" />
                        </InputAdornment>
                      ),
                    },
                  }}
                />
                <Button
                  variant="outlined"
                  color="inherit"
                  disabled={savingFolder || syncing}
                  onClick={() => void handleSaveFolder()}
                  sx={{ height: 40, px: 2, borderColor: 'divider' }}
                >
                  {savingFolder ? '...' : 'Kaydet'}
                </Button>
              </Stack>
              {folderInput.trim() && folderInput.trim() !== normalizedFolderId && (
                <Typography variant="caption" color="primary" sx={{ display: 'block', mt: 0.5 }}>
                  Ayıklanan saf klasör ID:{' '}
                  <Box component="code" sx={{ fontFamily: 'monospace', fontWeight: 700 }}>
                    {normalizedFolderId}
                  </Box>
                </Typography>
              )}
            </Box>

            {error && (
              <Alert severity="error" variant="outlined">
                <Stack spacing={1}>
                  <Typography variant="caption">{error}</Typography>
                  {needsReauth && (
                    <Box>
                      <Button
                        size="small"
                        variant="contained"
                        color="error"
                        disabled={syncing}
                        startIcon={<VpnKeyOutlinedIcon fontSize="small" />}
                        onClick={() => void runSync({ forceReauth: true })}
                      >
                        Google Drive Yeniden Yetkilendir
                      </Button>
                    </Box>
                  )}
                </Stack>
              </Alert>
            )}

            {logs.length > 0 && (
              <Stack spacing={1}>
                <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
                  <Typography variant="caption" sx={{ fontWeight: 700 }}>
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
                  </Typography>

                  {!syncing && failedFileLogs.length > 0 && (
                    <Button
                      size="small"
                      variant="outlined"
                      color="warning"
                      startIcon={<RefreshIcon fontSize="small" />}
                      onClick={handleRetryFailed}
                    >
                      Hatalı Dosyaları Tekrar Dene ({failedFileLogs.length})
                    </Button>
                  )}
                </Stack>

                <Paper sx={{ maxHeight: 230, overflowY: 'auto' }}>
                  <List dense disablePadding>
                    {logs.map((l, idx) => (
                      <ListItem key={`${l.taskKey}-${idx}`} divider={idx < logs.length - 1} alignItems="flex-start">
                        <ListItemIcon sx={{ minWidth: 30, mt: 0.5 }}>
                          {renderStatusIcon(l.action)}
                        </ListItemIcon>
                        <ListItemText
                          primary={
                            <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', gap: 1 }}>
                              <Typography variant="caption" noWrap sx={{ fontWeight: 600 }}>
                                {l.label}
                              </Typography>
                              {renderStatusBadge(l.action)}
                            </Stack>
                          }
                          secondary={
                            <Box component="span">
                              <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>
                                {l.fileName}
                              </Typography>
                              {l.message && (
                                <Typography variant="caption" color="error" sx={{ display: 'block', mt: 0.25 }}>
                                  {l.message}
                                </Typography>
                              )}
                            </Box>
                          }
                        />
                      </ListItem>
                    ))}
                  </List>
                </Paper>
              </Stack>
            )}

            {!syncing && hasAnyError && canReportToFounder && (
              <Alert
                severity="error"
                variant="outlined"
                action={
                  <Button
                    size="small"
                    variant="contained"
                    color="warning"
                    disabled={reportedToFounder}
                    startIcon={<SendIcon fontSize="small" />}
                    onClick={() => setReportModalOpen(true)}
                    sx={{ whiteSpace: 'nowrap' }}
                  >
                    {reportedToFounder ? 'Kurucu Admine İletildi ✓' : 'Hatayı Kurucu Admine İlet'}
                  </Button>
                }
              >
                <Typography variant="caption">
                  Çözülemeyen bir hata mı var? Hata özetini Kurucu Admine iletebilirsiniz.
                </Typography>
              </Alert>
            )}
          </Stack>
        </DialogContent>

        <DialogActions>
          <Button variant="outlined" color="inherit" disabled={syncing} onClick={onClose}>
            Kapat
          </Button>
          {!syncing && failedFileLogs.length > 0 && (
            <Button
              variant="outlined"
              color="warning"
              startIcon={<RefreshIcon fontSize="small" />}
              onClick={handleRetryFailed}
            >
              Hatalı Dosyaları Tekrar Dene
            </Button>
          )}
          <Button
            variant="contained"
            disabled={syncing || !activeTerm}
            startIcon={<CloudUploadOutlinedIcon fontSize="small" />}
            onClick={() => void runSync()}
          >
            {syncing ? 'Drive Güncelleniyor...' : `Drive'ı Güncelle (${expectedFiles} Dosya)`}
          </Button>
        </DialogActions>
      </Dialog>

      {reportModalOpen && (
        <ReportErrorToFounderModal
          payload={errorReportPayload}
          onClose={() => setReportModalOpen(false)}
          onSent={() => setReportedToFounder(true)}
        />
      )}
    </>
  );
}
