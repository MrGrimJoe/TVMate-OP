/**
 * Minimal Google Drive client: folders and resumable uploads, with the `drive.file` scope.
 * That scope lets the app see only files it created itself, never the rest of the person's Drive.
 */
export type DriveErrorKind = 'auth' | 'quota' | 'rate' | 'server' | 'network' | 'not_found' | 'bad_request';

export class DriveError extends Error {
  readonly kind: DriveErrorKind;
  readonly status?: number;
  constructor(kind: DriveErrorKind, message: string, status?: number) {
    super(message);
    this.name = 'DriveError';
    this.kind = kind;
    this.status = status;
  }
}

export function classifyDriveFailure(status: number, body: string): DriveError {
  let reason = '';
  try {
    const parsed = JSON.parse(body) as { error?: { errors?: Array<{ reason?: string }>; status?: string } };
    reason = parsed.error?.errors?.[0]?.reason ?? parsed.error?.status ?? '';
  } catch {
    // Not JSON; classify by status alone.
  }
  if (status === 401) return new DriveError('auth', 'Google Drive access expired. Reconnect Drive to continue.', status);
  if (status === 403) {
    if (/storageQuotaExceeded/i.test(reason)) return new DriveError('quota', 'Your Google Drive is full.', status);
    if (/rateLimit|userRateLimit|quotaExceeded/i.test(reason)) return new DriveError('rate', 'Google is asking the app to slow down.', status);
    return new DriveError('auth', 'Google Drive refused the request. Reconnect Drive and allow file access.', status);
  }
  if (status === 404) return new DriveError('not_found', 'A Drive folder or upload session was not found.', status);
  if (status === 429) return new DriveError('rate', 'Google is asking the app to slow down.', status);
  if (status >= 500) return new DriveError('server', `Google Drive had a problem (HTTP ${status}).`, status);
  return new DriveError('bad_request', `Google Drive rejected the request (HTTP ${status}).`, status);
}

const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
export const CHUNK_BYTES = 8 * 1024 * 1024; // a multiple of 256 KiB, as the resumable protocol requires

const q = (s: string) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

/** Folder and file names that are safe in Drive and readable to a person. */
export function safeName(name: string, fallback = 'Untitled'): string {
  const cleaned = name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  return cleaned || fallback;
}

export class DriveClient {
  private folderCache = new Map<string, string>();

  constructor(
    private readonly getToken: () => string | null,
    private readonly fetchImpl: typeof fetch = (...args) => fetch(...args)
  ) {}

  clearCache(): void {
    this.folderCache.clear();
  }

  private async call(url: string, init: RequestInit): Promise<Response> {
    const token = this.getToken();
    if (!token) throw new DriveError('auth', 'Google Drive is not connected.');
    let res: Response;
    try {
      res = await this.fetchImpl(url, { ...init, headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token}` } });
    } catch {
      throw new DriveError('network', 'Could not reach Google Drive. Check the connection.');
    }
    return res;
  }

  private async json<T>(res: Response): Promise<T> {
    const text = await res.text();
    if (!res.ok) throw classifyDriveFailure(res.status, text);
    return JSON.parse(text) as T;
  }

  /** Returns the id of the last folder in the path, creating any that are missing. */
  async ensureFolderPath(path: string[]): Promise<string> {
    let parent = 'root';
    const soFar: string[] = [];
    for (const raw of path) {
      const name = safeName(raw);
      soFar.push(name);
      const key = soFar.join('/');
      const cached = this.folderCache.get(key);
      if (cached) {
        parent = cached;
        continue;
      }
      const query = `mimeType='application/vnd.google-apps.folder' and name='${q(name)}' and '${q(parent)}' in parents and trashed=false`;
      const found = await this.json<{ files?: Array<{ id: string }> }>(
        await this.call(`${API}/files?q=${encodeURIComponent(query)}&fields=files(id)&pageSize=1&spaces=drive`, { method: 'GET' })
      );
      let id = found.files?.[0]?.id;
      if (!id) {
        const created = await this.json<{ id: string }>(
          await this.call(`${API}/files?fields=id`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json; charset=UTF-8' },
            body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder', parents: [parent] }),
          })
        );
        id = created.id;
      }
      this.folderCache.set(key, id);
      parent = id;
    }
    return parent;
  }

  async uploadFile(args: { name: string; mimeType: string; parentId: string; blob: Blob; chunkBytes?: number }): Promise<{ id: string }> {
    const total = args.blob.size;
    if (total === 0) throw new DriveError('bad_request', 'The recording is empty.');
    const chunk = Math.max(256 * 1024, Math.floor((args.chunkBytes ?? CHUNK_BYTES) / (256 * 1024)) * 256 * 1024);

    const init = await this.call(`${UPLOAD}?uploadType=resumable&fields=id`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': args.mimeType,
        'X-Upload-Content-Length': String(total),
      },
      body: JSON.stringify({ name: safeName(args.name), parents: [args.parentId] }),
    });
    if (!init.ok) throw classifyDriveFailure(init.status, await init.text());
    const session = init.headers.get('Location');
    if (!session) throw new DriveError('bad_request', 'Google Drive did not start an upload session.');

    let offset = 0;
    while (offset < total) {
      const end = Math.min(offset + chunk, total);
      let res: Response;
      try {
        res = await this.fetchImpl(session, {
          method: 'PUT',
          headers: { 'Content-Range': `bytes ${offset}-${end - 1}/${total}` },
          body: args.blob.slice(offset, end),
        });
      } catch {
        throw new DriveError('network', 'The upload was interrupted. It will be retried.');
      }
      if (res.status === 308) {
        // Drive says how much it has; trust that over our own count in case a chunk was only partly kept.
        const range = /bytes=0-(\d+)/.exec(res.headers.get('Range') ?? '');
        offset = range ? Number(range[1]) + 1 : end;
        continue;
      }
      if (res.ok) {
        const body = JSON.parse(await res.text()) as { id: string };
        return { id: body.id };
      }
      throw classifyDriveFailure(res.status, await res.text());
    }
    throw new DriveError('bad_request', 'Google Drive did not confirm the upload.');
  }

  async about(): Promise<{ email?: string; usedBytes?: number; limitBytes?: number }> {
    const a = await this.json<{ user?: { emailAddress?: string }; storageQuota?: { usage?: string; limit?: string } }>(
      await this.call(`${API}/about?fields=user(emailAddress),storageQuota(usage,limit)`, { method: 'GET' })
    );
    return {
      email: a.user?.emailAddress,
      usedBytes: a.storageQuota?.usage ? Number(a.storageQuota.usage) : undefined,
      limitBytes: a.storageQuota?.limit ? Number(a.storageQuota.limit) : undefined,
    };
  }
}
