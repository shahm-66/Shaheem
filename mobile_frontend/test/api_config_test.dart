// Unit tests for the single API configuration source: origin-only base
// URLs and the canonical `/api/v1` join.

import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_frontend/data/api/api_config.dart';

void main() {
  group('parseBaseUri accepts an origin only', () {
    test('local and hosted origins, with or without a trailing slash', () {
      expect(
        ApiConfig.parseBaseUri('http://127.0.0.1:5147').toString(),
        'http://127.0.0.1:5147',
      );
      expect(
        ApiConfig.parseBaseUri(' https://shahm-api.onrender.com/ ').toString(),
        'https://shahm-api.onrender.com',
      );
    });

    test('empty, a path, a query, user info or another scheme → null', () {
      for (final raw in [
        '',
        '   ',
        'https://api.example.com/api/v1',
        'https://api.example.com/prefix/',
        'https://api.example.com?x=1',
        'https://api.example.com#frag',
        'https://user:pw@api.example.com',
        'ftp://api.example.com',
        // Passwords travel in requests: plain http only on this machine.
        'http://api.example.com',
        'http://192.168.1.10:5147',
        'http://localhost.example.com',
        'api.example.com',
      ]) {
        expect(ApiConfig.parseBaseUri(raw), isNull, reason: raw);
      }
    });
  });

  group('endpoint joins the prefix exactly once', () {
    final base = Uri.parse('https://shahm-api.onrender.com');

    test('origin + /api/v1 + operation path, with an encoded query', () {
      expect(
        ApiConfig.endpoint(base, '/auth/login').toString(),
        'https://shahm-api.onrender.com/api/v1/auth/login',
      );
      expect(
        ApiConfig.endpoint(
          Uri.parse('http://localhost:5147'),
          '/admin/captain-registration-requests',
          query: {'status': 'pending'},
        ).toString(),
        'http://localhost:5147/api/v1/admin/captain-registration-requests?status=pending',
      );
    });

    test('a path that repeats the prefix or is relative is refused', () {
      expect(
        () => ApiConfig.endpoint(base, '/api/v1/auth/login'),
        throwsArgumentError,
      );
      expect(() => ApiConfig.endpoint(base, 'auth/login'), throwsArgumentError);
    });

    test('query values are encoded and already-encoded segments kept', () {
      expect(
        ApiConfig.endpoint(
          base,
          '/captain/registration-requests/a%2Fb%20c/status',
          query: {'q': 'أ&b=c d'},
        ).toString(),
        'https://shahm-api.onrender.com/api/v1/captain/registration-requests'
        '/a%2Fb%20c/status?q=%D8%A3%26b%3Dc+d',
      );
    });
  });
}
