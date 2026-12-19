import type { AcademicTerm, FormerMember, Member, Team } from '../types/database';
import {
  buildFormerMembersWorkbook,
  buildSingleTeamWorkbook,
  buildSummaryWorkbook,
  workbookToXlsxBlob,
} from './exportExcel';
import { updateAcademicTermDriveIds, updateTeam } from './api';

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

const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive';
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const FOLDER_MIME = 'application/vnd.google-apps.folder';

const RETRY_DELAYS_MS = [1000, 2500];
const RETRYABLE_STATUSES = new Set([429, 500, 502, 503, 504]);

let gisLoadedPromise: Promise<void> | null = null;
let cachedAccessToken: string | null = null;
let cachedTokenExpiresAt = 0;

export class DriveApiError extends Error {
  status?: number;
  isAuthError: boolean;

  constructor(message: string, status?: number, isAuthError = false) {
    super(message);
    this.name = 'DriveApiError';
    this.status = status;
    this.isAuthError = isAuthError;
  }
}

export function clearDriveAccessToken(): void {
  cachedAccessToken = null;
  cachedTokenExpiresAt = 0;
}

/**
 * Tam Google Drive klasör URL'si yapıştırılsa bile saf klasör ID'sini otomatik ayıklar.
 * Örn: https://drive.google.com/drive/folders/1AbCdEfGh?usp=sharing -> 1AbCdEfGh
 */
export function extractDriveFolderId(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  const folderMatch = trimmed.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  if (folderMatch?.[1]) {
    return folderMatch[1];
  }

  const idParamMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (idParamMatch?.[1]) {
    return idParamMatch[1];
  }

  return trimmed
    .split(/[?&#]/)[0]
    .replace(/^\/+|\/+$/g, '')
    .trim();
}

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

export async function requestDriveAccessToken(forceReauth = false): Promise<string> {
  if (!forceReauth && cachedAccessToken && Date.now() < cachedTokenExpiresAt) {
    return cachedAccessToken;
  }

  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim();
  if (!clientId) {
    throw new DriveApiError(
      'VITE_GOOGLE_CLIENT_ID tanımlı değil. Google Drive senkronizasyonu için .env dosyasına ekleyin.',
    );
  }

  await loadGisScript();

  return new Promise<string>((resolve, reject) => {
    if (!window.google?.accounts?.oauth2) {
      reject(new DriveApiError('Google OAuth2 istemcisi başlatılamadı.'));
      return;
    }

    const tokenClient = window.google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: DRIVE_SCOPE,
      callback: (resp) => {
        if (resp.error || !resp.access_token) {
          reject(
            new DriveApiError(
              resp.error_description || resp.error || 'Google Drive izni alınamadı.',
              401,
              true,
            ),
          );
          return;
        }
        cachedAccessToken = resp.access_token;
        cachedTokenExpiresAt = Date.now() + 50 * 60 * 1000;
        resolve(resp.access_token);
      },
    });

    tokenClient.requestAccessToken({ prompt: forceReauth ? 'consent' : '' });
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function parseFriendlyDriveError(status: number, rawBody: string, contextLabel: string): string {
  let apiMsg = '';
  try {
    const parsed = JSON.parse(rawBody) as { error?: { message?: string } };
    apiMsg = parsed.error?.message?.trim() ?? '';
  } catch {
    apiMsg = rawBody.slice(0, 140).trim();
  }

  if (status === 401) {
    return 'Google Drive oturum süreniz dolmuş veya erişim yetkisi geçersiz. Lütfen yeniden yetkilendirin.';
  }
  if (status === 403) {
    const isInsufficientScope =
      /insufficientPermissions|ACCESS_TOKEN_SCOPE_INSUFFICIENT/i.test(rawBody);
    if (isInsufficientScope) {
      return `${contextLabel}: Google Drive erişim kapsamı yetersiz (403). Lütfen "Google Drive Yeniden Yetkilendir" ile yeni izinleri onaylayın.`;
    }
    return `${contextLabel}: Google Drive erişim izni yetersiz (403). Klasör paylaşım yetkisini kontrol edin veya yeniden yetkilendirin.`;
  }
  if (status === 404) {
    return `${contextLabel}: Hedef Drive öğesi bulunamadı (404).`;
  }
  if (status === 429) {
    return `${contextLabel}: Google Drive istek limiti aşıldı (429). Kısa süre sonra tekrar deneyin.`;
  }
  if (status >= 500) {
    return `${contextLabel}: Google Drive sunucusu geçici hata verdi (${status}).`;
  }
  return apiMsg ? `${contextLabel} (${status}): ${apiMsg}` : `${contextLabel} (${status})`;
}

/**
 * Geçici ağ hatalarında veya 429/5xx yanıtlarında en fazla 2 kez (1sn -> 2.5sn) otomatik yeniden dener.
 * 401 yanıtında token önbelleğini temizler ve yeniden yetkilendirme hatası fırlatır.
 */
async function fetchDriveWithRetry(
  url: string,
  initFactory: () => RequestInit,
  contextLabel: string,
  allowNotFound = false,
): Promise<Response> {
  let lastError: unknown = null;

  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt += 1) {
    try {
      const res = await fetch(url, initFactory());

      if (res.status === 401) {
        clearDriveAccessToken();
        const body = await res.text().catch(() => '');
        throw new DriveApiError(parseFriendlyDriveError(401, body, contextLabel), 401, true);
      }

      if (res.status === 403) {
        clearDriveAccessToken();
        const body = await res.text().catch(() => '');
        throw new DriveApiError(parseFriendlyDriveError(403, body, contextLabel), 403, true);
      }

      if (allowNotFound && res.status === 404) {
        return res;
      }

      if (res.ok) {
        return res;
      }

      if (RETRYABLE_STATUSES.has(res.status) && attempt < RETRY_DELAYS_MS.length) {
        await sleep(RETRY_DELAYS_MS[attempt]);
        continue;
      }

      const body = await res.text().catch(() => '');
      throw new DriveApiError(parseFriendlyDriveError(res.status, body, contextLabel), res.status);
    } catch (err) {
      if (err instanceof DriveApiError) {
        throw err;
      }
      lastError = err;
      if (attempt < RETRY_DELAYS_MS.length) {
        await sleep(RETRY_DELAYS_MS[attempt]);
        continue;
      }
    }
  }

  throw new DriveApiError(
    `${contextLabel}: Ağ bağlantısı hatası (${lastError instanceof Error ? lastError.message : 'bağlantı kurulamadı'}).`,
  );
}

/**
 * Aktif dönem etiketinden 2 haneli kısa dönem kodu üretir: "2026-2027" -> "26_27"
 */
export function getTermShortCode(termLabel: string): string {
  const match = termLabel.trim().match(/^(\d{4})-(\d{4})$/);
  if (match) {
    return `${match[1].slice(-2)}_${match[2].slice(-2)}`;
  }
  return sanitizeFileNamePart(termLabel);
}

/**
 * Çakışma önleyici 6 karakterlik benzersiz ek üretir (örn. a9f3c1)
 */
function generateUniqueSuffix(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(3);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return Math.random().toString(16).slice(2, 8).padEnd(6, '0');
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

function escapeDriveQueryValue(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

interface DriveItemMeta {
  id: string;
  name: string;
  mimeType?: string;
  trashed?: boolean;
  parents?: string[];
}

async function getDriveItemMetadata(
  accessToken: string,
  itemId: string,
  contextLabel: string,
  isRootCheck = false,
): Promise<DriveItemMeta | null> {
  const url =
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(itemId)}` +
    '?fields=id,name,mimeType,trashed,parents&supportsAllDrives=true';

  const res = await fetchDriveWithRetry(
    url,
    () => ({
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    }),
    contextLabel,
    true,
  );

  if (res.status === 404) {
    const rawErrorBody = await res.text().catch(() => '');
    const logFn = isRootCheck ? console.error : console.warn;
    logFn('[GoogleDrive] 404 Not Found:', {
      contextLabel,
      itemId,
      status: res.status,
      rawErrorBody,
    });
    return null;
  }

  return (await res.json()) as DriveItemMeta;
}

async function searchActiveFolder(
  accessToken: string,
  folderName: string,
  parentFolderId?: string,
): Promise<DriveItemMeta | null> {
  const queryParts = [
    `mimeType='${FOLDER_MIME}'`,
    `name='${escapeDriveQueryValue(folderName)}'`,
    'trashed=false',
  ];
  if (parentFolderId) {
    queryParts.push(`'${escapeDriveQueryValue(parentFolderId)}' in parents`);
  }

  const url =
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(queryParts.join(' and '))}` +
    '&orderBy=modifiedTime desc&fields=files(id,name,mimeType,trashed,parents)&pageSize=5&supportsAllDrives=true&includeItemsFromAllDrives=true';

  const res = await fetchDriveWithRetry(
    url,
    () => ({
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    }),
    `Klasör arama (${folderName})`,
  );

  const data = (await res.json()) as { files?: DriveItemMeta[] };
  return (data.files ?? []).find((f) => f.trashed !== true) ?? null;
}

async function createDriveFolder(
  accessToken: string,
  folderName: string,
  parentFolderId?: string,
): Promise<DriveItemMeta> {
  const metadata: Record<string, unknown> = {
    name: folderName,
    mimeType: FOLDER_MIME,
  };
  if (parentFolderId) {
    metadata.parents = [parentFolderId];
  }

  const res = await fetchDriveWithRetry(
    'https://www.googleapis.com/drive/v3/files?fields=id,name,mimeType,trashed,parents&supportsAllDrives=true',
    () => ({
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(metadata),
    }),
    `Klasör oluşturma (${folderName})`,
  );

  return (await res.json()) as DriveItemMeta;
}

/**
 * Klasör doğrulama & otomatik onarım:
 * 1) Kayıtlı ID varsa mevcut, trashed=false ve beklenen üst klasörde olduğunu doğrular.
 * 2) Silinmiş / çöpte / taşınmışsa üst klasörde aynı isimde aktif klasör arar; bulursa bağlar.
 * 3) Bulamazsa sıfırdan oluşturur.
 */
async function ensureDriveSubfolder(params: {
  accessToken: string;
  savedFolderId?: string | null;
  folderName: string;
  parentFolderId?: string;
}): Promise<{ id: string; name: string; status: 'verified' | 'relinked' | 'recreated' }> {
  const savedId = params.savedFolderId?.trim() || '';

  if (savedId) {
    const meta = await getDriveItemMetadata(
      params.accessToken,
      savedId,
      `Klasör doğrulama (${params.folderName})`,
    );
    const inExpectedParent =
      !params.parentFolderId || (meta?.parents ?? []).includes(params.parentFolderId);

    if (meta && meta.trashed !== true && meta.mimeType === FOLDER_MIME && inExpectedParent) {
      return { id: meta.id, name: meta.name, status: 'verified' };
    }
  }

  const existing = await searchActiveFolder(
    params.accessToken,
    params.folderName,
    params.parentFolderId,
  );
  if (existing) {
    return { id: existing.id, name: existing.name, status: 'relinked' };
  }

  const created = await createDriveFolder(
    params.accessToken,
    params.folderName,
    params.parentFolderId,
  );
  return { id: created.id, name: created.name, status: 'recreated' };
}

async function searchActiveFileByPrefix(
  accessToken: string,
  targetFolderId: string,
  namePrefix: string,
): Promise<DriveItemMeta | null> {
  const queryParts = [
    `'${escapeDriveQueryValue(targetFolderId)}' in parents`,
    'trashed=false',
    `mimeType!='${FOLDER_MIME}'`,
    `name contains '${escapeDriveQueryValue(namePrefix)}'`,
  ];

  const url =
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(queryParts.join(' and '))}` +
    '&orderBy=modifiedTime desc&fields=files(id,name,mimeType,trashed,parents)&pageSize=10&supportsAllDrives=true&includeItemsFromAllDrives=true';

  const res = await fetchDriveWithRetry(
    url,
    () => ({
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    }),
    `Aktif dosya arama (${namePrefix})`,
  );

  const data = (await res.json()) as { files?: DriveItemMeta[] };
  const candidates = (data.files ?? []).filter((f) => f.trashed !== true);
  if (candidates.length === 0) return null;

  const exactPrefix = candidates.find(
    (f) => f.name.toLowerCase().startsWith(namePrefix.toLowerCase()) && f.name.toLowerCase().endsWith('.xlsx'),
  );
  return exactPrefix ?? candidates[0];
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

  const res = await fetchDriveWithRetry(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name&supportsAllDrives=true',
    () => {
      const form = new FormData();
      form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
      form.append('file', blob);
      return {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}` },
        body: form,
      };
    },
    `Dosya oluşturma (${fileName})`,
  );

  return (await res.json()) as { id: string; name: string };
}

async function updateDriveXlsxFile(
  accessToken: string,
  fileId: string,
  blob: Blob,
  label: string,
): Promise<{ id: string; name: string }> {
  const res = await fetchDriveWithRetry(
    `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileId)}?uploadType=media&fields=id,name&supportsAllDrives=true`,
    () => ({
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': XLSX_MIME,
      },
      body: blob,
    }),
    `Dosya güncelleme (${label})`,
  );

  return (await res.json()) as { id: string; name: string };
}

/**
 * 3 Aşamalı Hibrit Dosya Eşleştirme ve Kendi Kendini Onarma:
 * 1) Kayıtlı drive_file_id -> mevcut, trashed===false ve doğru klasördeyse PATCH ('updated')
 * 2) Yoksa / 404 / çöpte / yanlış klasördeyse hedef klasörde önek araması -> bulunursa PATCH + DB güncelle ('relinked')
 * 3) Hâlâ bulunamazsa sıfırdan oluştur (POST) + yeni ID'yi DB'ye yaz ('recreated')
 */
async function syncSingleXlsxSelfHealing(params: {
  accessToken: string;
  label: string;
  savedFileId?: string | null;
  savedFileName?: string | null;
  targetFolderId: string;
  namePrefix: string;
  createFileName: string;
  blob: Blob;
  onPersistIds: (fileId: string, fileName: string) => Promise<void>;
}): Promise<{ action: 'updated' | 'relinked' | 'recreated'; fileId: string; fileName: string }> {
  const savedId = params.savedFileId?.trim() || '';

  // Aşama 1: Kayıtlı ID doğrulaması (trashed === true ise kesinlikle güncellenmez)
  if (savedId) {
    const meta = await getDriveItemMetadata(
      params.accessToken,
      savedId,
      `Dosya doğrulama (${params.label})`,
    );
    const inTargetFolder = (meta?.parents ?? []).includes(params.targetFolderId);
    if (meta && meta.trashed !== true && inTargetFolder) {
      const updated = await updateDriveXlsxFile(
        params.accessToken,
        meta.id,
        params.blob,
        params.label,
      );
      return {
        action: 'updated',
        fileId: updated.id,
        fileName: updated.name || params.savedFileName || params.createFileName,
      };
    }
  }

  // Aşama 2: Hedef klasörde isim önekiyle aktif dosya arama
  const matched = await searchActiveFileByPrefix(
    params.accessToken,
    params.targetFolderId,
    params.namePrefix,
  );
  if (matched) {
    const updated = await updateDriveXlsxFile(
      params.accessToken,
      matched.id,
      params.blob,
      params.label,
    );
    const finalName = updated.name || matched.name;
    await params.onPersistIds(updated.id, finalName);
    return {
      action: 'relinked',
      fileId: updated.id,
      fileName: finalName,
    };
  }

  // Aşama 3: Sıfırdan yeniden oluşturma
  const created = await createDriveXlsxFile(
    params.accessToken,
    params.createFileName,
    params.blob,
    params.targetFolderId,
  );
  await params.onPersistIds(created.id, created.name);
  return {
    action: 'recreated',
    fileId: created.id,
    fileName: created.name,
  };
}

export type DriveSyncAction = 'updated' | 'relinked' | 'recreated' | 'error';

export interface DriveSyncLogItem {
  taskKey: string;
  kind: 'folder' | 'file';
  label: string;
  fileName: string;
  action: DriveSyncAction;
  message?: string;
  isAuthError?: boolean;
}

export async function syncAllToGoogleDrive(params: {
  activeTerm: AcademicTerm;
  teams: Team[];
  allMembers: Member[];
  formerMembers: FormerMember[];
  rootDriveFolderId: string;
  forceReauth?: boolean;
  onlyTaskKeys?: string[];
  onProgress: (log: DriveSyncLogItem) => void;
}): Promise<DriveSyncLogItem[]> {
  const accessToken = await requestDriveAccessToken(Boolean(params.forceReauth));
  const logs: DriveSyncLogItem[] = [];
  const filterSet = params.onlyTaskKeys && params.onlyTaskKeys.length > 0 ? new Set(params.onlyTaskKeys) : null;

  const pushLog = (item: DriveSyncLogItem) => {
    logs.push(item);
    params.onProgress(item);
  };

  const cleanRoot = extractDriveFolderId(params.rootDriveFolderId);

  // 1) Ana Klasör Doğrulaması (ayarlıysa var olduğu, çöpte olmadığı ve klasör olduğu kesin doğrulanır)
  if (cleanRoot) {
    const rootMeta = await getDriveItemMetadata(accessToken, cleanRoot, 'Ana Drive Klasörü', true);
    if (!rootMeta) {
      throw new DriveApiError(
        "Ana Drive klasörü bulunamadı veya bu Google hesabının klasöre erişim yetkisi yok. Klasör ID'sini ve klasörde Düzenleyici (Editor) yetkiniz olduğunu kontrol edin.",
        404,
      );
    }
    if (rootMeta.trashed === true) {
      throw new DriveApiError(
        "Seçili Ana Drive klasörü Google Drive çöp kutusunda. Lütfen klasörü geri yükleyin veya farklı bir klasör ID'si girin.",
        404,
      );
    }
    if (rootMeta.mimeType !== FOLDER_MIME) {
      throw new DriveApiError(
        "Girilen Google Drive ID'si bir klasöre ait değil. Lütfen dosya yerine bir klasör linki veya ID'si girin.",
        400,
      );
    }
  }

  const termShortCode = getTermShortCode(params.activeTerm.label);

  // 2) Dönem Klasörü (<YYYY-YYYY>/) Doğrulama ve Otomatik Onarım
  const termFolder = await ensureDriveSubfolder({
    accessToken,
    savedFolderId: params.activeTerm.drive_folder_id,
    folderName: params.activeTerm.label,
    parentFolderId: cleanRoot || undefined,
  });
  const termFolderId = termFolder.id;

  if (termFolder.status !== 'verified' || termFolderId !== (params.activeTerm.drive_folder_id ?? '')) {
    await updateAcademicTermDriveIds(params.activeTerm.id, {
      drive_folder_id: termFolderId,
    });
    pushLog({
      taskKey: 'folder:term',
      kind: 'folder',
      label: `Dönem Klasörü (${params.activeTerm.label})`,
      fileName: `${termFolder.name}/`,
      action: termFolder.status === 'relinked' ? 'relinked' : 'recreated',
    });
  }

  // 3) Takimlar/ Alt Klasörü Doğrulama ve Otomatik Onarım
  const teamsFolder = await ensureDriveSubfolder({
    accessToken,
    savedFolderId: params.activeTerm.teams_drive_folder_id,
    folderName: 'Takimlar',
    parentFolderId: termFolderId,
  });
  const teamsFolderId = teamsFolder.id;

  if (teamsFolder.status !== 'verified' || teamsFolderId !== (params.activeTerm.teams_drive_folder_id ?? '')) {
    await updateAcademicTermDriveIds(params.activeTerm.id, {
      teams_drive_folder_id: teamsFolderId,
    });
    pushLog({
      taskKey: 'folder:teams',
      kind: 'folder',
      label: `Takımlar Alt Klasörü (${params.activeTerm.label}/Takimlar)`,
      fileName: `${params.activeTerm.label}/Takimlar/`,
      action: teamsFolder.status === 'relinked' ? 'relinked' : 'recreated',
    });
  }

  // 4) Genel Özet Dosyası: <YYYY-YYYY>/MMK_TAKIMLAR_<KK_KK>_<ek>.xlsx
  if (!filterSet || filterSet.has('master')) {
    const masterPrefix = `MMK_TAKIMLAR_${termShortCode}_`;
    const fallbackMasterName = `${masterPrefix}${generateUniqueSuffix()}.xlsx`;
    try {
      const masterWb = buildSummaryWorkbook(params.teams, params.allMembers);
      const masterBlob = workbookToXlsxBlob(masterWb);

      const res = await syncSingleXlsxSelfHealing({
        accessToken,
        label: 'Genel Özet Dosyası',
        savedFileId: params.activeTerm.master_excel_drive_file_id,
        savedFileName: params.activeTerm.master_excel_drive_file_name,
        targetFolderId: termFolderId,
        namePrefix: masterPrefix,
        createFileName: fallbackMasterName,
        blob: masterBlob,
        onPersistIds: async (fileId, fileName) => {
          await updateAcademicTermDriveIds(params.activeTerm.id, {
            master_excel_drive_file_id: fileId,
            master_excel_drive_file_name: fileName,
          });
        },
      });

      pushLog({
        taskKey: 'master',
        kind: 'file',
        label: 'Genel Özet Dosyası',
        fileName: res.fileName,
        action: res.action,
      });
    } catch (err) {
      pushLog({
        taskKey: 'master',
        kind: 'file',
        label: 'Genel Özet Dosyası',
        fileName: params.activeTerm.master_excel_drive_file_name || fallbackMasterName,
        action: 'error',
        message: err instanceof Error ? err.message : 'Bilinmeyen hata',
        isAuthError: err instanceof DriveApiError && err.isAuthError,
      });
    }
  }

  // 5) Eski Üyeler Dosyası (Tüm Dönemler — tam veri kurtarma destekli):
  //    <YYYY-YYYY>/eski_uyeler_tumdonem_<ek>.xlsx
  if (!filterSet || filterSet.has('former_members')) {
    const formerPrefix = 'eski_uyeler_tumdonem_';
    const fallbackFormerName = `${formerPrefix}${generateUniqueSuffix()}.xlsx`;
    try {
      const formerWb = buildFormerMembersWorkbook(params.formerMembers, params.activeTerm.label);
      const formerBlob = workbookToXlsxBlob(formerWb);

      const res = await syncSingleXlsxSelfHealing({
        accessToken,
        label: 'Eski Üyeler (Tüm Dönemler)',
        savedFileId: params.activeTerm.former_members_excel_drive_file_id,
        savedFileName: params.activeTerm.former_members_excel_drive_file_name,
        targetFolderId: termFolderId,
        namePrefix: formerPrefix,
        createFileName: fallbackFormerName,
        blob: formerBlob,
        onPersistIds: async (fileId, fileName) => {
          await updateAcademicTermDriveIds(params.activeTerm.id, {
            former_members_excel_drive_file_id: fileId,
            former_members_excel_drive_file_name: fileName,
          });
        },
      });

      pushLog({
        taskKey: 'former_members',
        kind: 'file',
        label: 'Eski Üyeler (Tüm Dönemler)',
        fileName: res.fileName,
        action: res.action,
      });
    } catch (err) {
      pushLog({
        taskKey: 'former_members',
        kind: 'file',
        label: 'Eski Üyeler (Tüm Dönemler)',
        fileName: params.activeTerm.former_members_excel_drive_file_name || fallbackFormerName,
        action: 'error',
        message: err instanceof Error ? err.message : 'Bilinmeyen hata',
        isAuthError: err instanceof DriveApiError && err.isAuthError,
      });
    }
  }

  // 6) Takım Bazlı Dosyalar (<YYYY-YYYY>/Takimlar/<Takim_Adi>_<KK_KK>_<ek>.xlsx)
  for (const team of params.teams) {
    const taskKey = `team:${team.id}`;
    if (filterSet && !filterSet.has(taskKey)) continue;

    const teamPrefix = `${sanitizeFileNamePart(team.name)}_${termShortCode}_`;
    const fallbackTeamFileName = `${teamPrefix}${generateUniqueSuffix()}.xlsx`;

    try {
      const teamMembers = params.allMembers.filter((m) => m.team_id === team.id);
      const wb = buildSingleTeamWorkbook(team, teamMembers);
      const blob = workbookToXlsxBlob(wb);

      const res = await syncSingleXlsxSelfHealing({
        accessToken,
        label: team.name,
        savedFileId: team.drive_file_id,
        savedFileName: team.drive_file_name,
        targetFolderId: teamsFolderId,
        namePrefix: teamPrefix,
        createFileName: fallbackTeamFileName,
        blob,
        onPersistIds: async (fileId, fileName) => {
          await updateTeam(team.id, {
            drive_file_id: fileId,
            drive_file_name: fileName,
          });
        },
      });

      pushLog({
        taskKey,
        kind: 'file',
        label: team.name,
        fileName: `Takimlar/${res.fileName}`,
        action: res.action,
      });
    } catch (err) {
      pushLog({
        taskKey,
        kind: 'file',
        label: team.name,
        fileName: `Takimlar/${team.drive_file_name || fallbackTeamFileName}`,
        action: 'error',
        message: err instanceof Error ? err.message : 'Bilinmeyen hata',
        isAuthError: err instanceof DriveApiError && err.isAuthError,
      });
    }
  }

  return logs;
}
