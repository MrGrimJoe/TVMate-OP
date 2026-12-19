import { describe, expect, it } from 'vitest';
import {
  hexToBase64Url,
  parseHeaderString,
  parseKodiLicense,
  validateDrmConfig,
} from '../src/player/drm';

describe('validateDrmConfig', () => {
  it('accepts a Widevine config with an https license server and headers', () => {
    const res = validateDrmConfig({
      system: 'widevine',
      licenseServerUrl: 'https://license.example.com/wv',
      licenseHeaders: { Authorization: 'Bearer abc' },
    });
    expect(res.valid).toBe(true);
    expect(res.config?.licenseHeaders).toEqual({ Authorization: 'Bearer abc' });
  });

  it('rejects plain http license servers except on localhost', () => {
    expect(validateDrmConfig({ system: 'widevine', licenseServerUrl: 'http://license.example.com' }).valid).toBe(false);
    expect(validateDrmConfig({ system: 'widevine', licenseServerUrl: 'http://localhost:8080/lic' }).valid).toBe(true);
  });

  it('rejects dangerous schemes and missing servers', () => {
    expect(validateDrmConfig({ system: 'playready', licenseServerUrl: 'javascript:alert(1)' }).valid).toBe(false);
    expect(validateDrmConfig({ system: 'playready' }).valid).toBe(false);
  });

  it('rejects headers browsers will not let scripts set', () => {
    const res = validateDrmConfig({
      system: 'widevine',
      licenseServerUrl: 'https://license.example.com',
      licenseHeaders: { Cookie: 'a=b' },
    });
    expect(res.valid).toBe(false);
  });

  it('requires a certificate for FairPlay', () => {
    expect(validateDrmConfig({ system: 'fairplay', licenseServerUrl: 'https://l.example.com' }).valid).toBe(false);
    expect(
      validateDrmConfig({
        system: 'fairplay',
        licenseServerUrl: 'https://l.example.com',
        certificateUrl: 'https://l.example.com/cert',
      }).valid
    ).toBe(true);
  });

  it('validates and normalises ClearKey pairs', () => {
    const ok = validateDrmConfig({
      system: 'clearkey',
      clearKeys: { '00112233-4455-6677-8899-AABBCCDDEEFF': '0123456789ABCDEF0123456789ABCDEF' },
    });
    expect(ok.valid).toBe(true);
    expect(ok.config?.clearKeys).toEqual({
      '00112233445566778899aabbccddeeff': '0123456789abcdef0123456789abcdef',
    });
    expect(validateDrmConfig({ system: 'clearkey', clearKeys: { abc: 'def' } }).valid).toBe(false);
    expect(validateDrmConfig({ system: 'clearkey' }).valid).toBe(false);
  });
});

describe('hexToBase64Url', () => {
  it('encodes without padding using the URL alphabet', () => {
    expect(hexToBase64Url('000102030405060708090a0b0c0d0e0f')).toBe('AAECAwQFBgcICQoLDA0ODw');
    expect(hexToBase64Url('fbff')).toBe('-_8');
  });
});

describe('parseHeaderString', () => {
  it('splits and decodes Kodi-style header strings', () => {
    expect(parseHeaderString('Authorization=Bearer%20xyz&X-Custom=1')).toEqual({
      Authorization: 'Bearer xyz',
      'X-Custom': '1',
    });
  });
});

describe('parseKodiLicense', () => {
  it('maps Widevine license_type and key', () => {
    const res = parseKodiLicense('com.widevine.alpha', 'https://lic.example.com/w|User-Agent=x&X-Token=1|R{SSM}|');
    // User-Agent is a forbidden browser header, so the entry is refused instead of silently altered.
    expect(res.config).toBeUndefined();
    expect(res.warning).toMatch(/User-Agent/);

    const ok = parseKodiLicense('com.widevine.alpha', 'https://lic.example.com/w|X-Token=1|R{SSM}|');
    expect(ok.config?.system).toBe('widevine');
    expect(ok.config?.licenseHeaders).toEqual({ 'X-Token': '1' });
  });

  it('maps ClearKey kid:key pairs', () => {
    const res = parseKodiLicense(
      'org.w3.clearkey',
      '00112233445566778899aabbccddeeff:0123456789abcdef0123456789abcdef'
    );
    expect(res.config?.system).toBe('clearkey');
  });

  it('refuses custom request bodies instead of guessing', () => {
    const res = parseKodiLicense('com.widevine.alpha', 'https://lic.example.com/w||{"a":1}|');
    expect(res.config).toBeUndefined();
    expect(res.warning).toMatch(/not supported/);
  });

  it('ignores entries without a license type', () => {
    expect(parseKodiLicense(undefined, 'x')).toEqual({});
  });
});
