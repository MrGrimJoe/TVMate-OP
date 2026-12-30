import { describe, expect, it } from 'vitest';
import { failureReason } from './failureReason';

describe('failureReason', () => {
  it('names the common failures', () => {
    expect(failureReason('NetworkError: HttpStatusCodeInvalid 403 Forbidden')).toMatch(/refused access/);
    expect(failureReason('The stream stopped: HTTP 404')).toMatch(/no longer has/);
    expect(failureReason('The stream stopped responding.')).toMatch(/stopped sending/);
    expect(failureReason('HLS network error while fetching stream segments.')).toMatch(/could not be reached/);
    expect(failureReason('Media error code 3')).toMatch(/format/);
  });
  it('never repeats the address or password', () => {
    expect(failureReason('failed http://x.tv/live/user/secretpw/1.ts')).not.toContain('secretpw');
  });
  it('says offline first', () => expect(failureReason('403', false)).toMatch(/offline/));
});
