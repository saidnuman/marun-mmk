import type { FormerMember, Member, Team } from '../types/database';
import {
  buildFormerMembersWorkbook,
  buildSingleTeamWorkbook,
  buildSummaryWorkbook,
  workbookToXlsxBlob,
} from './exportExcel';
import { saveAppSetting, updateTeam } from './api';

declare global {
  interface Window {
    google?: {
      accounts: {
        oauth2: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            callback: (response: { access_token?: string; error?: string; error_description?: string }) => void;
          }) => {
            requestAccessToken: (overrideConfig?: { prompt?: string }) => void;
          };
        };
      };
    };
  }
}

const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

let gisLoadedPromise: Promise<void> | null = null;
let cachedAccessToken: string | null = null;
let cachedTokenExpiresAt = 0;

function loadGisScript(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (gisLoadedPromise) return gisLoadedPromise;

  gisLoadedPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Google Identity Services betiği yüklenemedi.'));
    document.head.appendChild(script);
  });

  return gisLoadedPromise;
}

export async function requestDriveAccessToken(): Promise<string> {
  if (cachedAccessToken && Date.now() < cachedTokenExpiresAt) {
    return cachedAccessToken;
  }

  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim();
  if (!clientId) {
    throw new Error(
      'VITE_GOOGLE_CLIENT_ID tanımlı değil. Google Drive senkronizasyonu için .env dosyasına ekleyin.',
    );
  }

  await loadGisScript();

  return new Promise<string>((resolve, reject) => {
    if (!window.google?.accounts?.oauth2) {
      reject(new Error('Google OAuth2 istemcisi başlatılamadı.'));
      return;
    }

    const tokenClient = window.google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: DRIVE_SCOPE,
      callback: (resp) => {
        if (resp.error || !resp.access_token) {
          reject(new Error(resp.error_description || resp.error || 'Google Drive izni alınamadı.'));
          return;
        }
        cachedAccessToken = resp.access_token;
        cachedTokenExpiresAt = Date.now() + 50 * 60 * 1000;
        resolve(resp.access_token);
      },
    });

    tokenClient.requestAccessToken({ prompt: '' });
  });
}

function formatTimestampForFilename(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}_${pad(date.getHours())}${pad(date.getMinutes())}`;
}

function sanitizeFileNamePart(name: string): string {
  const normalized = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ı/g, 'i')
    .replace(/İ/g, 'I')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return normalized || 'Takim';
}

async function createDriveXlsxFile(
  accessToken: string,
  fileName: string,
  blob: Blob,
  folderId?: string,
): Promise<{ id: string; name: string }> {
  const metadata: Record<string, unknown> = {
    name: fileName,
    mimeType: XLSX_MIME,
  };
  if (folderId?.trim()) {
    metadata.parents = [folderId.trim()];
  }

  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('file', blob);

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name',
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
      body: form,
    },
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Drive dosya oluşturma hatası (${fileName}): ${res.status} ${errText}`);
  }

  return (await res.json()) as { id: string; name: string };
}

async function updateDriveXlsxFile(
  accessToken: string,
  fileId: string,
  blob: Blob,
): Promise<{ id: string; name: string }> {
  const res = await fetch(
    `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileId)}?uploadType=media&fields=id,name`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': XLSX_MIME,
      },
      body: blob,
    },
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Drive dosya güncelleme hatası (${fileId}): ${res.status} ${errText}`);
  }

  return (await res.json()) as { id: string; name: string };
}

export interface DriveSyncLogItem {
  label: string;
  fileName: string;
  action: 'updated' | 'created' | 'error';
  message?: string;
}

export async function syncAllToGoogleDrive(params: {
  teams: Team[];
  allMembers: Member[];
  formerMembers: FormerMember[];
  driveFolderId: string;
  masterExcelDriveFileId: string;
  formerMembersExcelDriveFileId: string;
  onProgress: (log: DriveSyncLogItem) => void;
}): Promise<DriveSyncLogItem[]> {
  const accessToken = await requestDriveAccessToken();
  const logs: DriveSyncLogItem[] = [];

  const pushLog = (item: DriveSyncLogItem) => {
    logs.push(item);
    params.onProgress(item);
  };

  // 1) MMK_TAKIMLAR.xlsx (Ana Özet Dosyası)
  try {
    const masterWb = buildSummaryWorkbook(params.teams, params.allMembers);
    const masterBlob = workbookToXlsxBlob(masterWb);

    if (params.masterExcelDriveFileId.trim()) {
      const updated = await updateDriveXlsxFile(
        accessToken,
        params.masterExcelDriveFileId.trim(),
        masterBlob,
      );
      pushLog({
        label: 'Ana Özet Dosyası',
        fileName: updated.name || 'MMK_TAKIMLAR.xlsx',
        action: 'updated',
      });
    } else {
      const created = await createDriveXlsxFile(
        accessToken,
        'MMK_TAKIMLAR.xlsx',
        masterBlob,
        params.driveFolderId,
      );
      await saveAppSetting('master_excel_drive_file_id', created.id);
      pushLog({
        label: 'Ana Özet Dosyası',
        fileName: created.name,
        action: 'created',
      });
    }
  } catch (err) {
    pushLog({
      label: 'Ana Özet Dosyası',
      fileName: 'MMK_TAKIMLAR.xlsx',
      action: 'error',
      message: err instanceof Error ? err.message : 'Bilinmeyen hata',
    });
  }

  // 2) Her mevcut takım için ayrı .xlsx (T.C. Kimlik No dahil; silinen takımların Drive dosyalarına dokunulmaz)
  const ts = formatTimestampForFilename();

  for (const team of params.teams) {
    const teamMembers = params.allMembers.filter((m) => m.team_id === team.id);
    const wb = buildSingleTeamWorkbook(team, teamMembers);
    const blob = workbookToXlsxBlob(wb);

    try {
      if (team.drive_file_id?.trim()) {
        const updated = await updateDriveXlsxFile(accessToken, team.drive_file_id.trim(), blob);
        pushLog({
          label: team.name,
          fileName: updated.name || team.drive_file_name || `${team.name}.xlsx`,
          action: 'updated',
        });
      } else {
        const uniqueName = `${sanitizeFileNamePart(team.name)}_${ts}.xlsx`;
        const created = await createDriveXlsxFile(
          accessToken,
          uniqueName,
          blob,
          params.driveFolderId,
        );
        await updateTeam(team.id, {
          drive_file_id: created.id,
          drive_file_name: created.name,
        });
        pushLog({
          label: team.name,
          fileName: created.name,
          action: 'created',
        });
      }
    } catch (err) {
      pushLog({
        label: team.name,
        fileName: team.drive_file_name || `${team.name}.xlsx`,
        action: 'error',
        message: err instanceof Error ? err.message : 'Bilinmeyen hata',
      });
    }
  }

  // 3) eski_üyeler.xlsx (Eski Üyeler Arşivi — varsa üzerine güncelle, yoksa oluştur ve ID'sini kaydet)
  try {
    const formerWb = buildFormerMembersWorkbook(params.formerMembers);
    const formerBlob = workbookToXlsxBlob(formerWb);

    if (params.formerMembersExcelDriveFileId.trim()) {
      const updated = await updateDriveXlsxFile(
        accessToken,
        params.formerMembersExcelDriveFileId.trim(),
        formerBlob,
      );
      pushLog({
        label: 'Eski Üyeler Arşivi',
        fileName: updated.name || 'eski_üyeler.xlsx',
        action: 'updated',
      });
    } else {
      const created = await createDriveXlsxFile(
        accessToken,
        'eski_üyeler.xlsx',
        formerBlob,
        params.driveFolderId,
      );
      await saveAppSetting('former_members_excel_drive_file_id', created.id);
      pushLog({
        label: 'Eski Üyeler Arşivi',
        fileName: created.name,
        action: 'created',
      });
    }
  } catch (err) {
    pushLog({
      label: 'Eski Üyeler Arşivi',
      fileName: 'eski_üyeler.xlsx',
      action: 'error',
      message: err instanceof Error ? err.message : 'Bilinmeyen hata',
    });
  }

  return logs;
}
