import { DriveAuth } from '../recording/driveAuth';
import { collectBackup, openBackup, restoreBackup, sealBackup } from './backup';

/** Merge the shared file into this device, then write the result back. A wrong passphrase stops before any write. */
export async function syncThrough(pass: string, read: () => Promise<string>, write: (text: string) => Promise<void>): Promise<void> {
  const remote = await read();
  if (remote) await restoreBackup(await openBackup(remote, pass));
  await write(await sealBackup(await collectBackup(), pass));
}

const NAME = 'tvmate-sync.json';
const API = 'https://www.googleapis.com';
const auth = new DriveAuth();

export async function driveSync(clientId: string, pass: string): Promise<void> {
  if (!auth.getToken()) await auth.connect(clientId);
  const request = async (url: string, init: RequestInit = {}) => {
    const res = await fetch(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${auth.getToken()}` } });
    if (!res.ok) throw new Error(`Google Drive answered ${res.status}.`);
    return res;
  };
  const q = encodeURIComponent(`name='${NAME}' and trashed=false`);
  let id: string | undefined = (await (await request(`${API}/drive/v3/files?q=${q}&fields=files(id)`)).json()).files?.[0]?.id;
  await syncThrough(
    pass,
    async () => (id ? (await request(`${API}/drive/v3/files/${id}?alt=media`)).text() : ''),
    async (text) => {
      id ??= (await (await request(`${API}/drive/v3/files`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: NAME }),
      })).json()).id;
      await request(`${API}/upload/drive/v3/files/${id}?uploadType=media`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: text,
      });
    },
  );
}
