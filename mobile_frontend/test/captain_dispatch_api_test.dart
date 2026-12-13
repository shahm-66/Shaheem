// Unit tests for the Slice C1 Captain adapters (D-A117): availability with
// idempotent retries, private offers and acceptance, active-order recovery,
// the foreground-only location gateway and the location reporter.

import 'dart:async';
import 'dart:convert';
import 'dart:io' show SocketException;
import 'dart:math';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:mobile_frontend/data/api/captain_api_session.dart';
import 'package:mobile_frontend/data/api/modules/auth/auth_api.dart';
import 'package:mobile_frontend/data/api/modules/captain_orders/captain_orders_api.dart';
import 'package:mobile_frontend/data/api/modules/captain_tracking/captain_tracking_api.dart';
import 'package:mobile_frontend/data/repositories/active_order_repository_api.dart';
import 'package:mobile_frontend/data/repositories/captain_availability_repository_api.dart';
import 'package:mobile_frontend/data/repositories/captain_location_reporter_api.dart';
import 'package:mobile_frontend/data/repositories/foreground_location_gateway.dart';
import 'package:mobile_frontend/data/repositories/order_offer_repository_api.dart';
import 'package:mobile_frontend/data/repositories/order_workflow_repository_api.dart';
import 'package:mobile_frontend/domain/entities/active_order.dart';
import 'package:mobile_frontend/domain/entities/captain_availability.dart';
import 'package:mobile_frontend/domain/entities/order_workflow.dart';
import 'package:mobile_frontend/domain/errors/availability_exceptions.dart';
import 'package:mobile_frontend/domain/errors/order_exceptions.dart';
import 'package:mobile_frontend/domain/errors/order_offer_exceptions.dart';
import 'package:mobile_frontend/domain/errors/order_workflow_exceptions.dart';
import 'package:mobile_frontend/domain/repositories/captain_location_reporter.dart';

import 'api_test_support.dart';
import 'fakes.dart';

const _orderId = '22222222-2222-4222-8222-222222222222';
const _offerId = '33333333-3333-4333-8333-333333333333';

Map<String, Object?> availabilityJson(bool available, {bool changed = true}) =>
    {
      'isAvailable': available,
      'changedAt': '2026-12-12T09:00:00+00:00',
      'changed': changed,
    };

Map<String, Object?> offerJson() => {
  'offerId': _offerId,
  'orderId': _orderId,
  'orderNumber': 'SHM-000042',
  'storeName': 'مطعم التجربة',
  'destinationLabel': 'عبدون',
  'deliveryFeeFils': 1500,
  'expiresAt': '2026-12-12T09:02:00+00:00',
  'remainingSeconds': 95,
};

Map<String, Object?> orderJson({
  String status = 'accepted',
  Object? goods = 12500,
  String? arrivedAt,
}) => {
  'orderId': _orderId,
  'orderNumber': 'SHM-000042',
  'status': status,
  'storeName': 'مطعم التجربة',
  'pickup': {'latitude': 31.95, 'longitude': 35.91},
  'destinationLabel': 'عبدون',
  'customerName': null,
  'customerPhone': '0790000000',
  'deliveryNotes': null,
  'deliveryFeeFils': 1500,
  'goodsAmountFils': goods,
  'pickupArrivedAt': arrivedAt,
  'createdAt': '2026-12-12T08:59:00+00:00',
};

/// Records what the availability adapter told the reporter.
class RecordingReporter implements CaptainLocationReporter {
  final List<bool> confirmed = [];
  int stops = 0;

  @override
  void availabilityConfirmed({required bool isAvailable}) =>
      confirmed.add(isAvailable);

  @override
  void stop() => stops++;
}

/// Scripted [DeviceLocationPlatform].
class FakeLocationPlatform implements DeviceLocationPlatform {
  bool service = true;
  bool serviceAfterRequest = true;
  ForegroundLocationPermission current = ForegroundLocationPermission.denied;
  ForegroundLocationPermission afterRequest =
      ForegroundLocationPermission.precise;
  DeviceLocationFix? fix = DeviceLocationFix(
    latitude: 31.95,
    longitude: 35.91,
    accuracyMeters: 12,
    capturedAt: DateTime.utc(2026, 12, 12, 9),
  );
  int permissionPrompts = 0;
  int servicePrompts = 0;

  @override
  Future<bool> serviceEnabled() async => service;

  @override
  Future<bool> requestService() async {
    servicePrompts++;
    return service = serviceAfterRequest;
  }

  @override
  Future<ForegroundLocationPermission> permission() async => current;

  @override
  Future<ForegroundLocationPermission> requestPermission() async {
    permissionPrompts++;
    return current = afterRequest;
  }

  @override
  Future<DeviceLocationFix?> currentFix() async => fix;

  @override
  Future<bool> openSettings() async => true;
}

void main() {
  late FakeServer server;
  late CaptainApiSession session;

  /// A fake server that refreshes the session and answers every other
  /// request with [answer].
  ShahmTestApis build(FutureOr<http.Response> Function(http.Request) answer) {
    server = FakeServer(
      (r) =>
          r.url.path.endsWith('/auth/refresh') ? tokens('a1', 'r2') : answer(r),
    );
    final transport = server.transport();
    session = CaptainApiSession(
      authApi: AuthApi(transport),
      store: MemorySessionStore('r1'),
    );
    return ShahmTestApis(
      CaptainTrackingApi(transport, session),
      CaptainOrdersApi(transport, session),
    );
  }

  group('availability', () {
    test('reads and changes the server value and tells the reporter', () async {
      var stored = false;
      final apis = build((r) {
        if (r.method == 'PUT') {
          stored = (jsonDecode(r.body) as Map)['isAvailable'] as bool;
        }
        return jsonResponse(200, availabilityJson(stored));
      });
      final reporter = RecordingReporter();
      final repo = CaptainAvailabilityRepositoryApi(
        apis.tracking,
        locationReporter: reporter,
        random: Random(1),
      );

      expect(await repo.getAvailability(), CaptainAvailability.unavailable);
      expect(
        await repo.setAvailability(CaptainAvailability.available),
        CaptainAvailability.available,
      );
      expect(reporter.confirmed, [false, true]);

      final put = server.to('/captain/availability').last;
      expect(put.headers['Authorization'], 'Bearer a1');
      expect(put.headers['Idempotency-Key'], matches(_uuidV4));
    });

    test(
      'a lost answer keeps the key; a definitive answer renews it',
      () async {
        var call = 0;
        final apis = build((r) {
          call++;
          if (call == 1) throw const SocketException('offline');
          return jsonResponse(200, availabilityJson(true));
        });
        final repo = CaptainAvailabilityRepositoryApi(
          apis.tracking,
          locationReporter: RecordingReporter(),
          random: Random(2),
        );

        await expectLater(
          repo.setAvailability(CaptainAvailability.available),
          throwsA(isA<AvailabilityNetworkUnavailableException>()),
        );
        await repo.setAvailability(CaptainAvailability.available);
        await repo.setAvailability(CaptainAvailability.available);

        final keys = [
          for (final r in server.to('/captain/availability'))
            r.headers['Idempotency-Key'],
        ];
        expect(keys, hasLength(3));
        expect(keys[1], keys[0], reason: 'the retry replays the same attempt');
        expect(keys[2], isNot(keys[1]), reason: 'a new tap is a new attempt');
      },
    );

    test('a refusal is rejected; a conflict is only unconfirmed', () async {
      var answer = problemResponse(403, 'forbidden');
      final apis = build((_) => answer);
      final reporter = RecordingReporter();
      final repo = CaptainAvailabilityRepositoryApi(
        apis.tracking,
        locationReporter: reporter,
      );

      await expectLater(
        repo.setAvailability(CaptainAvailability.available),
        throwsA(isA<AvailabilityRejectedException>()),
      );
      answer = problemResponse(409, 'concurrent_update');
      await expectLater(
        repo.setAvailability(CaptainAvailability.available),
        throwsA(isA<AvailabilityServiceUnavailableException>()),
      );
      answer = problemResponse(503, 'service_unavailable');
      await expectLater(
        repo.getAvailability(),
        throwsA(isA<AvailabilityServiceUnavailableException>()),
      );
      expect(reporter.confirmed, isEmpty, reason: 'no confirmed state');
    });
  });

  group('offers', () {
    test('maps the list without inventing commission or goods', () async {
      final apis = build((_) => jsonResponse(200, [offerJson()]));
      final offers = await OrderOfferRepositoryApi(
        apis.orders,
      ).getEligibleOffers();

      final offer = offers.single;
      expect(offer.id, _offerId);
      expect(offer.orderId, _orderId);
      expect(offer.merchantName, 'مطعم التجربة');
      expect(offer.deliveryAreaName, 'عبدون');
      expect(offer.deliveryFeeFils, 1500);
      expect(offer.commission, isNull);
      expect(offer.hasEarningsDisclosure, isFalse);
    });

    test('an unreadable list is a failure, never "no offers"', () async {
      final apis = build(
        (_) => jsonResponse(200, [
          {'offerId': 1},
        ]),
      );
      await expectLater(
        OrderOfferRepositoryApi(apis.orders).getEligibleOffers(),
        throwsA(isA<OrderOfferServiceUnavailableException>()),
      );
    });

    test('accept retries with the same key until the server answers', () async {
      var call = 0;
      final apis = build((r) {
        call++;
        if (call == 1) throw const SocketException('offline');
        return jsonResponse(200, orderJson());
      });
      final repo = OrderOfferRepositoryApi(apis.orders, random: Random(3));

      await expectLater(
        repo.acceptOffer(_offerId),
        throwsA(isA<OrderOfferNetworkUnavailableException>()),
      );
      await repo.acceptOffer(_offerId);

      final accepts = server.to('/captain/offers/$_offerId/accept');
      expect(accepts, hasLength(2));
      expect(accepts.every((r) => r.method == 'POST'), isTrue);
      expect(
        accepts[1].headers['Idempotency-Key'],
        accepts[0].headers['Idempotency-Key'],
      );
    });

    test('maps unavailable and not-eligible answers', () async {
      var answer = problemResponse(409, 'offer_unavailable');
      final apis = build((_) => answer);
      final repo = OrderOfferRepositoryApi(apis.orders);

      await expectLater(
        repo.acceptOffer(_offerId),
        throwsA(isA<OrderOfferNoLongerAvailableException>()),
      );
      answer = problemResponse(404, 'not_found');
      await expectLater(
        repo.acceptOffer(_offerId),
        throwsA(isA<OrderOfferNoLongerAvailableException>()),
      );
      answer = problemResponse(409, 'captain_not_eligible');
      await expectLater(
        repo.acceptOffer(_offerId),
        throwsA(isA<OrderOfferRefusedException>()),
      );
      answer = problemResponse(500, 'internal_error');
      await expectLater(
        repo.acceptOffer(_offerId),
        throwsA(isA<OrderOfferServiceUnavailableException>()),
      );
    });
  });

  group('active order', () {
    test('204 is "no active order"', () async {
      final apis = build((_) => http.Response('', 204));
      expect(
        await ActiveOrderRepositoryApi(apis.orders).getActiveOrder(),
        isNull,
      );
    });

    test(
      'a missing or malformed pickup point keeps the order visible',
      () async {
        for (final pickup in [
          null,
          'x',
          <String, Object?>{},
          {'latitude': 31.95},
          {'latitude': '31.95', 'longitude': 35.91},
          {'latitude': 0, 'longitude': 0},
          {'latitude': 135.0, 'longitude': 31.0},
        ]) {
          final apis = build(
            (_) => jsonResponse(200, {...orderJson(), 'pickup': pickup}),
          );
          final order = (await ActiveOrderRepositoryApi(
            apis.orders,
          ).getActiveOrder())!;
          expect(order.orderId, _orderId);
          expect(order.status, ActiveOrderStatus.accepted);
          expect(order.usablePickup, isNull);
        }
      },
    );

    test('maps the assigned view with order number and goods total', () async {
      final apis = build((_) => jsonResponse(200, orderJson()));
      final order = (await ActiveOrderRepositoryApi(
        apis.orders,
      ).getActiveOrder())!;

      expect(order.orderId, _orderId);
      expect(order.orderNumber, 'SHM-000042');
      expect(order.status, ActiveOrderStatus.accepted);
      expect(order.leg, ActiveOrderLeg.pickup);
      expect(order.restaurantName, 'مطعم التجربة');
      expect(order.usablePickup?.latitude, 31.95);
      expect(order.deliveryAreaName, 'عبدون');
      expect(order.deliveryFeeFils, 1500);
      expect(order.goodsAmountFils, 12500);
      expect(order.contactPhone, '0790000000');
      expect(order.contactName, isNull);
    });

    test(
      'null goods stays null; 0 stays 0; unknown status is unknown',
      () async {
        var body = orderJson(goods: null, status: 'something_new');
        final apis = build((_) => jsonResponse(200, body));
        final repo = ActiveOrderRepositoryApi(apis.orders);

        final none = (await repo.getActiveOrder())!;
        expect(none.goodsAmountFils, isNull);
        expect(none.status, ActiveOrderStatus.unknown);

        body = orderJson(goods: 0);
        expect((await repo.getActiveOrder())!.goodsAmountFils, 0);
      },
    );

    test('a failure is never "no order"', () async {
      final apis = build((_) => throw const SocketException('offline'));
      await expectLater(
        ActiveOrderRepositoryApi(apis.orders).getActiveOrder(),
        throwsA(isA<OrderNetworkUnavailableException>()),
      );
      final broken = build((_) => jsonResponse(200, {'orderId': _orderId}));
      await expectLater(
        ActiveOrderRepositoryApi(broken.orders).getActiveOrder(),
        throwsA(isA<OrderServiceUnavailableException>()),
      );
    });
  });

  group('arrival (Slice C2)', () {
    const target = OrderCommandTarget(orderId: _orderId);
    const key = '0123456789abcdef0123456789abcdef';

    test('records the first arrival with the operation key', () async {
      final apis = build(
        (_) => jsonResponse(
          200,
          orderJson(arrivedAt: '2026-12-12T09:05:00+00:00'),
        ),
      );
      final order = await OrderWorkflowRepositoryApi(
        apis.orders,
      ).arriveAtPickup(target, operationKey: key);

      expect(order.hasArrivedAtPickup, isTrue);
      expect(order.pickupArrivedAt, DateTime.utc(2026, 12, 12, 9, 5));
      final sent = server.to('/captain/orders/$_orderId/arrival').single;
      expect(sent.method, 'POST');
      expect(sent.headers['Idempotency-Key'], key);
    });

    test(
      'cancelled or unassigned is a state conflict; 5xx is unknown',
      () async {
        var answer = problemResponse(409, 'order_cancelled');
        final apis = build((_) => answer);
        final repo = OrderWorkflowRepositoryApi(apis.orders);

        await expectLater(
          repo.arriveAtPickup(target, operationKey: key),
          throwsA(isA<OrderStateConflictException>()),
        );
        answer = problemResponse(404, 'not_found');
        await expectLater(
          repo.arriveAtPickup(target, operationKey: key),
          throwsA(isA<OrderStateConflictException>()),
        );
        answer = problemResponse(503, 'service_unavailable');
        await expectLater(
          repo.arriveAtPickup(target, operationKey: key),
          throwsA(isA<OrderWorkflowServiceUnavailableException>()),
        );
      },
    );

    test('later stages have no server route and send nothing', () async {
      final apis = build((_) => jsonResponse(200, orderJson()));
      final repo = OrderWorkflowRepositoryApi(apis.orders);
      await expectLater(
        repo.confirmPickup(target, operationKey: key),
        throwsA(isA<OrderWorkflowNotConfiguredException>()),
      );
      await expectLater(
        repo.completeDelivery(target, operationKey: key),
        throwsA(isA<OrderWorkflowNotConfiguredException>()),
      );
      expect(server.requests, isEmpty);
    });
  });

  group('foreground location gateway', () {
    test('enforces only service and precise foreground location', () async {
      final platform = FakeLocationPlatform()
        ..current = ForegroundLocationPermission.precise;
      final result = await ForegroundLocationGateway(platform).check();

      expect(result.allGranted, isTrue);
      expect(result.required, AvailabilityPrerequisites.foregroundLocationOnly);
      // Background location and notifications are not claimed as granted.
      expect(
        result.status(AvailabilityRequirement.backgroundLocation),
        RequirementStatus.notConfigured,
      );
      expect(
        result.status(AvailabilityRequirement.notifications),
        RequirementStatus.notConfigured,
      );
    });

    test('check never prompts; requestMissing prompts once', () async {
      final platform = FakeLocationPlatform();
      final gateway = ForegroundLocationGateway(platform);

      final before = await gateway.check();
      expect(before.missing, [AvailabilityRequirement.preciseLocation]);
      expect(before.anyRequestable, isTrue);
      expect(platform.permissionPrompts, 0);

      final after = await gateway.requestMissing();
      expect(after.allGranted, isTrue);
      expect(platform.permissionPrompts, 1);
    });

    test(
      'approximate or refused-forever location needs the settings',
      () async {
        final platform = FakeLocationPlatform()
          ..current = ForegroundLocationPermission.approximate;
        final gateway = ForegroundLocationGateway(platform);
        expect((await gateway.check()).anyNeedsSettings, isTrue);

        platform
          ..current = ForegroundLocationPermission.precise
          ..service = false;
        final off = await gateway.check();
        expect(off.missing, [AvailabilityRequirement.locationService]);
        expect(off.anyNeedsSettings, isTrue);
      },
    );

    test('a fix needs the permission and valid coordinates', () async {
      final platform = FakeLocationPlatform();
      final gateway = ForegroundLocationGateway(platform);
      await expectLater(
        gateway.currentFix(),
        throwsA(isA<LocationPermissionDeniedException>()),
      );
      platform
        ..current = ForegroundLocationPermission.precise
        ..fix = DeviceLocationFix(
          latitude: 0,
          longitude: 0,
          accuracyMeters: 5,
          capturedAt: DateTime.utc(2026),
        );
      await expectLater(
        gateway.currentFix(),
        throwsA(isA<LocationUnavailableException>()),
      );
    });
  });

  group('location reporter', () {
    late FakeLocationPlatform platform;

    setUp(() {
      platform = FakeLocationPlatform()
        ..current = ForegroundLocationPermission.precise;
    });

    CaptainLocationReporterApi reporterFor(
      ShahmTestApis apis, {
      bool foreground = true,
    }) => CaptainLocationReporterApi(
      apis.tracking,
      ForegroundLocationGateway(platform),
      interval: const Duration(seconds: 30),
      isInForeground: () => foreground,
    );

    // testWidgets runs in fake time: `pump(d)` fires the timers due in d.
    testWidgets('reports at once and every interval only while Available', (
      tester,
    ) async {
      {
        final apis = build(
          (_) => jsonResponse(200, {
            'accepted': true,
            'receivedAt': '2026-12-12T09:00:00+00:00',
          }),
        );
        final reporter = reporterFor(apis);

        reporter.availabilityConfirmed(isAvailable: false);
        await tester.pump();
        expect(server.to('/captain/location'), isEmpty);

        reporter.availabilityConfirmed(isAvailable: true);
        await tester.pump();
        expect(server.to('/captain/location'), hasLength(1));
        final body =
            jsonDecode(server.to('/captain/location').single.body) as Map;
        expect(body['latitude'], 31.95);
        expect(body['accuracyMeters'], 12);
        expect(body['capturedAt'], '2026-12-12T09:00:00.000Z');

        // A repeated confirmation does not start a second timer.
        reporter.availabilityConfirmed(isAvailable: true);
        await tester.pump(const Duration(seconds: 30));
        expect(server.to('/captain/location'), hasLength(2));

        reporter.availabilityConfirmed(isAvailable: false);
        await tester.pump(const Duration(minutes: 2));
        expect(server.to('/captain/location'), hasLength(2));
        expect(reporter.isRunning, isFalse);
      }
    });

    testWidgets('skips ticks in the background and without permission', (
      tester,
    ) async {
      {
        final apis = build((_) => jsonResponse(200, {'accepted': true}));
        final background = reporterFor(apis, foreground: false);
        background.availabilityConfirmed(isAvailable: true);
        await tester.pump(const Duration(seconds: 61));
        expect(server.to('/captain/location'), isEmpty);
        background.stop();

        platform.current = ForegroundLocationPermission.denied;
        final denied = reporterFor(apis);
        denied.availabilityConfirmed(isAvailable: true);
        await tester.pump(const Duration(seconds: 61));
        expect(server.to('/captain/location'), isEmpty);
        expect(platform.permissionPrompts, 0, reason: 'never prompts');
        denied.stop();
      }
    });

    testWidgets('an ended session stops reporting', (tester) async {
      {
        final apis = build((r) => problemResponse(401, 'invalid_session'));
        // Refresh is refused too, so the session ends.
        server.handler = (r) => problemResponse(401, 'invalid_refresh_token');
        final reporter = reporterFor(apis);
        reporter.availabilityConfirmed(isAvailable: true);
        await tester.pump();
        expect(reporter.isRunning, isFalse);
      }
    });

    testWidgets('signing in or out through the auth wrapper stops it', (
      tester,
    ) async {
      {
        final apis = build((_) => jsonResponse(200, {'accepted': true}));
        final reporter = reporterFor(apis);
        final auth = LocationReportingAuthRepository(
          FakeAuthRepository(),
          reporter,
        );
        reporter.availabilityConfirmed(isAvailable: true);
        await tester.pump();
        expect(reporter.isRunning, isTrue);
        unawaited(auth.clearSession());
        expect(reporter.isRunning, isFalse);

        reporter.availabilityConfirmed(isAvailable: true);
        unawaited(auth.signIn(username: 'u', password: 'p'));
        expect(reporter.isRunning, isFalse);
      }
    });
  });
}

/// Version 4 UUID shape.
final _uuidV4 = RegExp(
  r'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$',
);

/// The two API modules over one fake server and session.
class ShahmTestApis {
  ShahmTestApis(this.tracking, this.orders);

  final CaptainTrackingApi tracking;
  final CaptainOrdersApi orders;
}
