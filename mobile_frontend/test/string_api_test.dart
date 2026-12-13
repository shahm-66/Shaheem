// The requests every Captain API class really sends, checked against literal
// URLs written here. `StringApi` is never used as the expected value, so a
// wrong route constant fails. Also guards that routes live only in
// `StringApi`.

import 'dart:convert';
import 'dart:io' show Directory, File;

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:mobile_frontend/data/api/api_config.dart';
import 'package:mobile_frontend/data/api/api_transport.dart';
import 'package:mobile_frontend/data/api/captain_api_session.dart';
import 'package:mobile_frontend/data/api/modules/auth/auth_api.dart';
import 'package:mobile_frontend/data/api/modules/captain_orders/captain_orders_api.dart';
import 'package:mobile_frontend/data/api/modules/captain_profile/captain_profile_api.dart';
import 'package:mobile_frontend/data/api/modules/captain_registration/captain_registration_api.dart';
import 'package:mobile_frontend/data/api/modules/captain_tracking/captain_tracking_api.dart';
import 'package:mobile_frontend/data/api/string_api.dart';

import 'api_test_support.dart';

/// Special characters in one segment: slash, space, query, fragment,
/// percent, plus and Arabic.
const _hostile = 'a/b c?d#e%2F+ش';

/// [_hostile] encoded exactly once.
const _encoded = 'a%2Fb%20c%3Fd%23e%252F%2B%D8%B4';

const _proof = 'proof-1';
const _key = '0123456789abcdef0123456789abcdef';

/// All API classes over one recording transport for [origin]. Every answer is
/// `200 {}`; only what was sent matters, so parse failures are ignored.
class _Recorder {
  _Recorder(String origin) {
    final transport = ShahmApiTransport(
      baseUri: ApiConfig.parseBaseUri(origin)!,
      client: MockClient((request) async {
        // The session's own refresh is answered but not recorded, except
        // when a test calls `AuthApi.refresh` directly.
        if (request.url.path.endsWith('/auth/refresh') && !recordRefresh) {
          return tokens('a1', 'r2');
        }
        requests.add(request);
        return jsonResponse(200, <String, Object?>{});
      }),
    );
    auth = AuthApi(transport);
    final session = CaptainApiSession(
      authApi: auth,
      store: MemorySessionStore('r1'),
    );
    registration = CaptainRegistrationApi(transport);
    profile = CaptainProfileApi(transport, session);
    tracking = CaptainTrackingApi(transport, session);
    orders = CaptainOrdersApi(transport, session);
  }

  final List<http.Request> requests = [];
  bool recordRefresh = false;
  late final AuthApi auth;
  late final CaptainRegistrationApi registration;
  late final CaptainProfileApi profile;
  late final CaptainTrackingApi tracking;
  late final CaptainOrdersApi orders;

  /// The single request [call] sends.
  Future<http.Request> sent(Future<Object?> Function() call) async {
    requests.clear();
    try {
      await call();
    } on Object {
      // `{}` is off-contract for most routes; the request is already kept.
    }
    return requests.single;
  }
}

/// One call with its literal verb, URL (after the origin), headers and body.
typedef _Route = ({
  String name,
  Future<Object?> Function(_Recorder r) call,
  String method,
  String url,
  Map<String, String> headers,
  Object? body,
});

const _bearer = {'Authorization': 'Bearer a1'};

final List<_Route> _routes = [
  (
    name: 'login',
    call: (r) => r.auth.login(username: 'cap', password: ' p w '),
    method: 'POST',
    url: '/api/v1/auth/login',
    headers: {},
    body: {
      'username': 'cap',
      'password': ' p w ',
      'clientType': 'captain_mobile',
    },
  ),
  (
    name: 'refresh',
    call: (r) {
      r.recordRefresh = true;
      return r.auth.refresh('r9');
    },
    method: 'POST',
    url: '/api/v1/auth/refresh',
    headers: {},
    body: {'refreshToken': 'r9'},
  ),
  (
    name: 'logout',
    call: (r) => r.auth.logout('a1'),
    method: 'POST',
    url: '/api/v1/auth/logout',
    headers: _bearer,
    body: null,
  ),
  (
    name: 'me',
    call: (r) => r.auth.me('a1'),
    method: 'GET',
    url: '/api/v1/auth/me',
    headers: _bearer,
    body: null,
  ),
  (
    name: 'registration submit',
    call: (r) => r.registration.submit(
      fullName: 'كابتن',
      phoneNumber: '0790000000',
      username: 'cap',
      password: 'pw',
      operationId: _key,
      proof: _proof,
    ),
    method: 'POST',
    url: '/api/v1/captain/registration-requests',
    headers: {'Idempotency-Key': _key, 'X-Shahm-Registration-Proof': _proof},
    body: {
      'fullName': 'كابتن',
      'phoneNumber': '0790000000',
      'username': 'cap',
      'password': 'pw',
    },
  ),
  (
    name: 'registration status',
    call: (r) => r.registration.status(requestId: _hostile, proof: _proof),
    method: 'GET',
    url: '/api/v1/captain/registration-requests/$_encoded/status',
    headers: {'X-Shahm-Registration-Proof': _proof},
    body: null,
  ),
  (
    name: 'profile',
    call: (r) => r.profile.getProfile(),
    method: 'GET',
    url: '/api/v1/captain/profile',
    headers: _bearer,
    body: null,
  ),
  (
    name: 'availability read',
    call: (r) => r.tracking.getAvailability(),
    method: 'GET',
    url: '/api/v1/captain/availability',
    headers: _bearer,
    body: null,
  ),
  (
    name: 'availability change',
    call: (r) =>
        r.tracking.setAvailability(isAvailable: true, idempotencyKey: _key),
    method: 'PUT',
    url: '/api/v1/captain/availability',
    headers: {..._bearer, 'Idempotency-Key': _key},
    body: {'isAvailable': true},
  ),
  (
    name: 'location',
    call: (r) => r.tracking.reportLocation(
      CaptainLocationSample(
        latitude: 31.95,
        longitude: 35.91,
        accuracyMeters: 12,
        capturedAt: DateTime.utc(2026, 12, 12, 9),
      ),
    ),
    method: 'PUT',
    url: '/api/v1/captain/location',
    headers: _bearer,
    body: {
      'latitude': 31.95,
      'longitude': 35.91,
      'accuracyMeters': 12.0,
      'capturedAt': '2026-12-12T09:00:00.000Z',
    },
  ),
  (
    name: 'offers',
    call: (r) => r.orders.getOffers(),
    method: 'GET',
    url: '/api/v1/captain/offers',
    headers: _bearer,
    body: null,
  ),
  (
    name: 'accept offer',
    call: (r) => r.orders.acceptOffer(offerId: _hostile, idempotencyKey: _key),
    method: 'POST',
    url: '/api/v1/captain/offers/$_encoded/accept',
    headers: {..._bearer, 'Idempotency-Key': _key},
    body: null,
  ),
  (
    name: 'active order',
    call: (r) => r.orders.getActiveOrder(),
    method: 'GET',
    url: '/api/v1/captain/orders/active',
    headers: _bearer,
    body: null,
  ),
  (
    name: 'arrival',
    call: (r) =>
        r.orders.recordArrival(orderRef: _hostile, idempotencyKey: _key),
    method: 'POST',
    url: '/api/v1/captain/orders/$_encoded/arrival',
    headers: {..._bearer, 'Idempotency-Key': _key},
    body: null,
  ),
];

void main() {
  // Local (iOS simulator, Android emulator) and hosted origins. A trailing
  // slash in the configured value must not reach the URL.
  for (final (configured, origin) in [
    ('http://localhost:5149', 'http://localhost:5149'),
    ('http://10.0.2.2:5149', 'http://10.0.2.2:5149'),
    ('https://shahm-api.onrender.com/', 'https://shahm-api.onrender.com'),
  ]) {
    group('requests to $origin', () {
      for (final route in _routes) {
        test('${route.name}: ${route.method} ${route.url}', () async {
          final recorder = _Recorder(configured);
          final request = await recorder.sent(() => route.call(recorder));

          expect(request.method, route.method);
          expect(request.url.toString(), '$origin${route.url}');
          expect('/api/v1'.allMatches(request.url.toString()), hasLength(1));
          // The complete header set, so a dropped or added one is caught.
          expect(request.headers, {
            'Accept': 'application/json',
            if (route.body != null)
              'Content-Type': startsWith('application/json'),
            ...route.headers,
          });
          expect(
            request.body.isEmpty ? null : jsonDecode(request.body),
            route.body,
          );
        });
      }
    });
  }

  test('an encoded segment decodes to the original single value', () async {
    final recorder = _Recorder('http://localhost:5149');
    final request = await recorder.sent(
      () =>
          recorder.orders.acceptOffer(offerId: _hostile, idempotencyKey: _key),
    );
    expect(request.url.pathSegments, [
      'api',
      'v1',
      'captain',
      'offers',
      _hostile,
      'accept',
    ]);
    expect(request.url.hasQuery, isFalse);
    expect(request.url.hasFragment, isFalse);
  });

  test('SHAHM routes and the origin are defined only in StringApi', () {
    // A quoted API path, the prefix or the define outside comments.
    final literal = RegExp(
      r'''['"](/api/v1|/auth/|/captain/)|['"]SHAHM_API_BASE_URL''',
    );
    final found = <String>[
      for (final file in Directory('lib').listSync(recursive: true))
        if (file is File && file.path.endsWith('.dart'))
          for (final line in file.readAsLinesSync())
            if (!line.trimLeft().startsWith('//') && literal.hasMatch(line))
              file.path,
    ];
    expect(found.toSet(), {'lib/data/api/string_api.dart'});
  });

  test('Google Maps links: literal app targets, coordinates only', () {
    const latitude = 31.9539;
    const longitude = 35.9106;
    expect(
      StringApi.googleMapsAndroidNavigation(
        latitude: latitude,
        longitude: longitude,
      ).toString(),
      'google.navigation:q=31.9539000,35.9106000&mode=d',
    );
    expect(
      StringApi.googleMapsIosNavigation(
        latitude: latitude,
        longitude: longitude,
      ).toString(),
      'comgooglemaps://?daddr=31.9539000,35.9106000&directionsmode=driving',
    );
  });

  test('the app has no embedded Google map, SDK key or Maps package', () {
    // D-A123: navigation is external only. The scheme declarations stay.
    final removed = RegExp(
      'google_maps_flutter|GMSServices|GMSApiKey|geo\\.API_KEY|SHAHM_GOOGLE',
    );
    for (final path in [
      'pubspec.yaml',
      'pubspec.lock',
      'android/app/build.gradle.kts',
      'android/app/src/main/AndroidManifest.xml',
      'ios/Runner/AppDelegate.swift',
      'ios/Runner/Info.plist',
    ]) {
      expect(removed.hasMatch(File(path).readAsStringSync()), isFalse);
    }
    for (final file in Directory('lib').listSync(recursive: true)) {
      if (file is File && file.path.endsWith('.dart')) {
        expect(removed.hasMatch(file.readAsStringSync()), isFalse);
      }
    }
    expect(
      File('android/app/src/main/AndroidManifest.xml').readAsStringSync(),
      contains('android:scheme="google.navigation"'),
    );
    expect(
      File('ios/Runner/Info.plist').readAsStringSync(),
      contains('<string>comgooglemaps</string>'),
    );
  });
}
