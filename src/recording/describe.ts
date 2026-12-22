import type { QueueSnapshot } from './queue';
import type { RecordingSettings } from './types';

export interface QueueDescription {
  tone: 'good' | 'warn' | 'bad' | 'idle' | 'active';
  headline: string;
  detail: string;
  /** What the person can do about it, if anything. */
  action?: 'reconnect' | 'retry' | 'upload_now';
}

function clock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Plain-language account of what the upload queue is doing and why. */
export function describeQueue(q: QueueSnapshot, settings: Pick<RecordingSettings, 'batchSize' | 'maxWaitSeconds'>, now: number, driveConnected: boolean): QueueDescription {
  const noun = (n: number) => `${n} segment${n === 1 ? '' : 's'}`;
  if (q.state === 'paused_auth' || (!driveConnected && q.pending > 0)) {
    return {
      tone: 'warn',
      headline: 'Waiting for Google Drive access',
      detail: `${noun(q.pending)} ${q.pending === 1 ? 'is' : 'are'} saved on this device and will upload as soon as Drive is connected. Drive access lasts about an hour, so long recordings need it renewed.`,
      action: 'reconnect',
    };
  }
  if (q.state === 'paused_offline') {
    return { tone: 'warn', headline: 'Offline', detail: `${noun(q.pending)} will upload when the connection is back.` };
  }
  if (q.state === 'paused_quota') {
    return { tone: 'bad', headline: 'Google Drive is full', detail: 'Free up space in Drive, then retry. Nothing has been lost; segments stay on this device.', action: 'retry' };
  }
  if (q.state === 'uploading') {
    return { tone: 'active', headline: 'Uploading', detail: `${noun(q.pending + q.uploading)} left in this batch.` };
  }
  if (q.failed > 0 && q.pending === 0) {
    return { tone: 'bad', headline: `${noun(q.failed)} could not be uploaded`, detail: q.lastError ?? 'They were tried several times and set aside.', action: 'retry' };
  }
  if (q.pending > 0) {
    const full = q.pending >= settings.batchSize;
    const wait = q.nextBatchAt !== undefined ? q.nextBatchAt - now : 0;
    return {
      tone: 'idle',
      headline: full ? 'Next batch is about to go' : `Waiting for the next batch`,
      detail: full
        ? `${noun(q.pending)} ready.`
        : `${q.pending} of ${settings.batchSize} segments are ready. The batch goes when it is full or in ${clock(wait)}, whichever comes first.`,
      action: 'upload_now',
    };
  }
  return { tone: 'good', headline: 'Nothing waiting', detail: q.uploaded > 0 ? `${noun(q.uploaded)} backed up so far.` : 'Segments appear here while a backup recording is running.' };
}
