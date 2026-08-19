import { describe, it, expect } from 'vitest';
import {
  isPrivateLanHttpOrigin,
  isPrivateLanIPv4,
  resolveListenHost,
} from '../lanAccess.js';

describe('lanAccess', () => {
  it('allows RFC1918 http origins', () => {
    expect(isPrivateLanHttpOrigin('http://192.168.1.10:3001')).toBe(true);
    expect(isPrivateLanHttpOrigin('http://10.0.0.5:3001')).toBe(true);
    expect(isPrivateLanHttpOrigin('http://172.16.0.2')).toBe(true);
  });

  it('rejects public or non-http origins', () => {
    expect(isPrivateLanHttpOrigin('https://192.168.1.10:3001')).toBe(false);
    expect(isPrivateLanHttpOrigin('http://8.8.8.8:3001')).toBe(false);
    expect(isPrivateLanIPv4('1.1.1.1')).toBe(false);
  });

  it('binds 0.0.0.0 only when LAN listen is on', () => {
    expect(resolveListenHost({ isDesktopProcess: true, lanListen: true })).toBe('0.0.0.0');
    expect(resolveListenHost({ isDesktopProcess: true, lanListen: false })).toBe('127.0.0.1');
  });
});
