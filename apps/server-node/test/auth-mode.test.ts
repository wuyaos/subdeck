import { describe, expect, it } from 'vitest';
import { resolveBindConfig } from '../src/auth-mode';

describe('resolveBindConfig (TEST_NO_AUTH loopback guard)', () => {
  it('defaults to 0.0.0.0 with authentication enabled', () => {
    expect(resolveBindConfig({})).toEqual({ hostname: '0.0.0.0', testNoAuth: false });
    expect(resolveBindConfig({ TEST_NO_AUTH: 'false' })).toEqual({
      hostname: '0.0.0.0',
      testNoAuth: false,
    });
  });

  it('narrows host to 127.0.0.1 automatically when TEST_NO_AUTH=true', () => {
    expect(resolveBindConfig({ TEST_NO_AUTH: 'true' })).toEqual({
      hostname: '127.0.0.1',
      testNoAuth: true,
    });
    expect(resolveBindConfig({ TEST_NO_AUTH: 'true', HOST: 'localhost' })).toEqual({
      hostname: 'localhost',
      testNoAuth: true,
    });
    expect(resolveBindConfig({ TEST_NO_AUTH: 'true', HOST: '::1' })).toEqual({
      hostname: '::1',
      testNoAuth: true,
    });
  });

  it('refuses to start with TEST_NO_AUTH=true on non-loopback hosts', () => {
    expect(() => resolveBindConfig({ TEST_NO_AUTH: 'true', HOST: '0.0.0.0' })).toThrow(
      /non-loopback/,
    );
    expect(() => resolveBindConfig({ TEST_NO_AUTH: 'true', HOST: '192.168.1.10' })).toThrow(
      /non-loopback/,
    );
  });
});
