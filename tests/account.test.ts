import { describe, expect, it } from 'vitest';
import { readAccount } from '../src/links/account';

describe('readAccount', () => {
  it('reads a provider message with a MAC', () => {
    expect(readAccount('Portal: http://tv.example:8080/c/\nMAC: 00-1a-79-ab-cd-ef')).toEqual(
      { type: 'stalker', url: 'http://tv.example:8080/c/', mac: '00:1A:79:AB:CD:EF' });
  });
  it('reads host, user and pass lines', () => {
    expect(readAccount('Host: tv.example:8000\n👤 Username: bob\nPassword: s3cret')).toEqual(
      { type: 'xtream', url: 'http://tv.example:8000', username: 'bob', password: 's3cret' });
  });
  it('reads a get.php link', () => {
    expect(readAccount('http://tv.example/get.php?username=a&password=b&type=m3u_plus')).toMatchObject(
      { type: 'xtream', url: 'http://tv.example', username: 'a' });
  });
  it('leaves plain streams alone', () => {
    expect(readAccount('https://cdn.example/live.m3u8')).toBeNull();
  });
});
