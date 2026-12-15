import 'dart:io' show SocketException;

import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_frontend/data/api/captain_api_session.dart';
import 'package:mobile_frontend/data/api/modules/auth/auth_api.dart';
import 'package:mobile_frontend/data/api/modules/captain_wallet/captain_wallet_api.dart';
import 'package:mobile_frontend/data/repositories/wallet_repository_api.dart';
import 'package:mobile_frontend/domain/use_cases/get_wallet.dart';
import 'package:mobile_frontend/helper/money/jod_format.dart';

import 'api_test_support.dart';

WalletRepositoryApi repositoryFor(FakeServer server) {
  final transport = server.transport();
  final session = CaptainApiSession(
    authApi: AuthApi(transport),
    store: MemorySessionStore('r1'),
  );
  return WalletRepositoryApi(CaptainWalletApi(transport, session));
}

void main() {
  test(
    'uses the Captain session and exact server amounts and window',
    () async {
      final server = FakeServer((request) {
        if (request.url.path.endsWith('/auth/refresh')) {
          return tokens('a1', 'r2');
        }
        return jsonResponse(200, {
          'balanceFils': -9007199254740992,
          'balanceFilsExact': '-9007199254740993',
          'debits': [
            {
              'id': 'entry',
              'debitedAt': '2026-12-12T09:00:00Z',
              'commissionFilsExact': '500',
              'merchantName': 'المتجر',
              'deliveryAreaName': 'خلدا',
            },
          ],
        });
      });
      final repository = repositoryFor(server);

      final result = await GetWallet(
        repository,
        now: () => DateTime.utc(2026, 12, 11),
      )();
      expect(result, isA<WalletLoaded>());
      final overview = (result as WalletLoaded).overview;
      expect(overview.summary.balanceFils, -9007199254740993);
      expect(overview.debits.single.commissionFils, BigInt.from(500));
      expect(overview.debits.single.deliveryAreaName, 'خلدا');
      final request = server.to('/captain/wallet').single;
      expect(request.method, 'GET');
      expect(request.headers['Authorization'], 'Bearer a1');
      expect(
        await GetDeliveryStatistics(repository)(),
        isA<DeliveryStatisticsNotConfigured>(),
      );
    },
  );

  const validDebit = {
    'id': 'entry',
    'debitedAt': '2026-12-12T09:00:00Z',
    'commissionFilsExact': '0',
  };

  final malformed = <String, Object>{
    'fractional balance': {'balanceFilsExact': '-0.50', 'debits': []},
    'missing exact balance': {'balanceFils': 500, 'debits': []},
    'invalid debit collection': {'balanceFilsExact': '0', 'debits': {}},
    'debit is not an object': {
      'balanceFilsExact': '0',
      'debits': [5],
    },
    'negative commission': {
      'balanceFilsExact': '0',
      'debits': [
        {...validDebit, 'commissionFilsExact': '-1'},
      ],
    },
    'timestamp without zone': {
      'balanceFilsExact': '0',
      'debits': [
        {...validDebit, 'debitedAt': '2026-12-12T09:00:00'},
      ],
    },
    'non-text label': {
      'balanceFilsExact': '0',
      'debits': [
        {...validDebit, 'merchantName': 2},
      ],
    },
  };

  for (final entry in malformed.entries) {
    test('invalid wallet response: ${entry.key}', () async {
      final server = FakeServer(
        (request) => request.url.path.endsWith('/auth/refresh')
            ? tokens('a1', 'r2')
            : jsonResponse(200, entry.value),
      );
      expect(await GetWallet(repositoryFor(server))(), isA<WalletFailure>());
    });
  }

  test('zero balance and an empty debit list load successfully', () async {
    final server = FakeServer(
      (request) => request.url.path.endsWith('/auth/refresh')
          ? tokens('a1', 'r2')
          : jsonResponse(200, {'balanceFilsExact': '0', 'debits': []}),
    );
    final result = await GetWallet(repositoryFor(server))() as WalletLoaded;
    expect(result.overview.summary.balanceFils, 0);
    expect(result.overview.debits, isEmpty);
  });

  test('missing optional debit labels and zero commission are valid', () async {
    final server = FakeServer(
      (request) => request.url.path.endsWith('/auth/refresh')
          ? tokens('a1', 'r2')
          : jsonResponse(200, {
              'balanceFilsExact': '1',
              'debits': [validDebit],
            }),
    );
    final result = await GetWallet(repositoryFor(server))() as WalletLoaded;
    final debit = result.overview.debits.single;
    expect(debit.commissionFils, BigInt.zero);
    expect(debit.merchantName, isNull);
    expect(debit.deliveryAreaName, isNull);
    expect(debit.orderId, isNull);
  });

  test(
    'formats the magnitude of the most negative ledger entry exactly',
    () async {
      final server = FakeServer(
        (request) => request.url.path.endsWith('/auth/refresh')
            ? tokens('a1', 'r2')
            : jsonResponse(200, {
                'balanceFilsExact': '-9223372036854775808',
                'debits': [
                  {...validDebit, 'commissionFilsExact': '9223372036854775808'},
                ],
              }),
      );
      final result = await GetWallet(repositoryFor(server))() as WalletLoaded;
      expect(result.overview.summary.balanceFils, -9223372036854775808);
      expect(
        formatExactJodFils(result.overview.debits.single.commissionFils),
        '9,223,372,036,854,775.808',
      );
    },
  );

  test('connectivity errors are distinct from backend errors', () async {
    final server = FakeServer((request) {
      if (request.url.path.endsWith('/auth/refresh')) return tokens('a1', 'r2');
      throw const SocketException('offline');
    });
    final getWallet = GetWallet(repositoryFor(server));
    expect(await getWallet(), isA<WalletNoInternet>());
    server.handler = (_) => problemResponse(503, 'service_unavailable');
    expect(await getWallet(), isA<WalletFailure>());
  });

  for (final (name, status, code, matcher) in [
    ('a missing wallet', 404, 'not_found', isA<WalletMissing>()),
    ('a 404 from outside the API', 404, 'route_error', isA<WalletFailure>()),
    ('a refused account', 403, 'forbidden', isA<WalletAccessDenied>()),
    ('the Staging gate', 403, 'team_access_denied', isA<WalletFailure>()),
  ]) {
    test('$name has its own outcome', () async {
      final server = FakeServer(
        (request) => request.url.path.endsWith('/auth/refresh')
            ? tokens('a1', 'r2')
            : problemResponse(status, code),
      );
      expect(await GetWallet(repositoryFor(server))(), matcher);
    });
  }

  test('a refused refresh reports an ended session', () async {
    final server = FakeServer(
      (_) => problemResponse(401, 'invalid_refresh_token'),
    );
    expect(await GetWallet(repositoryFor(server))(), isA<WalletSessionEnded>());
    expect(server.to('/captain/wallet'), isEmpty);
  });

  test('wallet read refreshes once and retries with the new token', () async {
    var refreshCount = 0;
    final server = FakeServer((request) {
      if (request.url.path.endsWith('/auth/refresh')) {
        refreshCount++;
        return tokens('a$refreshCount', 'r$refreshCount');
      }
      return request.headers['Authorization'] == 'Bearer a1'
          ? problemResponse(401, 'invalid_session')
          : jsonResponse(200, {'balanceFilsExact': '0', 'debits': []});
    });

    expect(await GetWallet(repositoryFor(server))(), isA<WalletLoaded>());
    expect(refreshCount, 2);
    expect(
      server.to('/captain/wallet').map((r) => r.headers['Authorization']),
      ['Bearer a1', 'Bearer a2'],
    );
  });
}
