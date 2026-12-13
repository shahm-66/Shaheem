// The single API configuration source: origin-only base URLs and the canonical `/api/v1` join.
import { describe, expect, it } from 'vitest';
import { apiUrl, parseApiBaseUrl } from '@/infrastructure/data/api/config';

describe('parseApiBaseUrl', () => {
  it.each([
    ['http://localhost:5147', 'http://localhost:5147'],
    [' https://shahm-api.onrender.com/ ', 'https://shahm-api.onrender.com'],
    ['https://api.example.com:8443', 'https://api.example.com:8443'],
  ])('accepts the origin %s', (raw, origin) => expect(parseApiBaseUrl(raw)).toBe(origin));

  it.each([undefined, null, '', '   ', 'https://api.example.com/api/v1', 'https://api.example.com/x/', 'https://api.example.com?x=1', 'https://api.example.com#f', 'https://u:p@api.example.com', 'ftp://api.example.com', 'http://api.example.com', 'http://192.168.1.10:5147', 'http://localhost.example.com', 'localhost:5147', 'not a url'])(
    'refuses %s',
    (raw) => expect(parseApiBaseUrl(raw)).toBeNull(),
  );
});

describe('apiUrl', () => {
  it('joins origin + /api/v1 + path exactly once, with an encoded query', () => {
    expect(apiUrl('https://shahm-api.onrender.com', '/auth/login')).toBe('https://shahm-api.onrender.com/api/v1/auth/login');
    expect(apiUrl('http://localhost:5147', '/admin/captain-registration-requests', { status: 'pending' })).toBe(
      'http://localhost:5147/api/v1/admin/captain-registration-requests?status=pending',
    );
    expect(apiUrl('http://localhost:5147', '/x', {})).toBe('http://localhost:5147/api/v1/x');
  });

  it('refuses a relative path or one that repeats the prefix', () => {
    expect(() => apiUrl('http://localhost:5147', '/api/v1/auth/login')).toThrow();
    expect(() => apiUrl('http://localhost:5147', 'auth/login')).toThrow();
  });
});
