// Sends foreground location fixes to `PUT /captain/location` while the
// server reports the captain as Available (Slice C1, D-A117).

import 'dart:async';

import 'package:flutter/widgets.dart';
import 'package:mobile_frontend/data/api/api_failure.dart';
import 'package:mobile_frontend/data/api/modules/captain_tracking/captain_tracking_api.dart';
import 'package:mobile_frontend/data/repositories/foreground_location_gateway.dart';
import 'package:mobile_frontend/domain/entities/app_user.dart';
import 'package:mobile_frontend/domain/repositories/auth_repository.dart';
import 'package:mobile_frontend/domain/repositories/captain_location_reporter.dart';

/// Reports one fix right away when the server confirms Available, then one
/// every [interval] (30 s, PRODUCT_OVERVIEW §3.6) while the app is in the
/// foreground. The server keeps a fix fresh for 90 s, so a short pause in
/// the background makes the captain un-offerable until the app returns,
/// which is the agreed behaviour of the foreground-only trial.
///
/// - Never prompts: a missing permission or a failed fix skips that tick.
/// - At most one send at a time; a slow tick is not stacked.
/// - A rejected session ([ApiSessionExpired]) stops reporting.
/// - Coordinates are never logged or stored on the device.
class CaptainLocationReporterApi implements CaptainLocationReporter {
  CaptainLocationReporterApi(
    this._api,
    this._gateway, {
    this.interval = const Duration(seconds: 30),
    bool Function()? isInForeground,
  }) : _isInForeground = isInForeground ?? _appIsResumed;

  final CaptainTrackingApi _api;
  final ForegroundLocationGateway _gateway;

  /// Time between two fixes.
  final Duration interval;

  final bool Function() _isInForeground;

  Timer? _timer;
  bool _sending = false;

  /// Whether reporting is running (for tests and diagnostics).
  bool get isRunning => _timer != null;

  @override
  void availabilityConfirmed({required bool isAvailable}) {
    if (!isAvailable) {
      stop();
      return;
    }
    if (_timer != null) return;
    _timer = Timer.periodic(interval, (_) => unawaited(_tick()));
    unawaited(_tick());
  }

  @override
  void stop() {
    _timer?.cancel();
    _timer = null;
  }

  /// One report: skipped in the background, while another is in flight,
  /// or when no usable fix is available.
  Future<void> _tick() async {
    if (_sending || _timer == null || !_isInForeground()) return;
    _sending = true;
    try {
      final fix = await _gateway.currentFix();
      if (_timer == null) return; // Stopped while reading the fix.
      await _api.reportLocation(
        CaptainLocationSample(
          latitude: fix.latitude,
          longitude: fix.longitude,
          accuracyMeters: fix.accuracyMeters,
          capturedAt: fix.capturedAt,
        ),
      );
    } on ApiSessionExpired {
      stop();
    } on Object {
      // Permission off, no fix, offline or a server error: try next tick.
    } finally {
      _sending = false;
    }
  }

  /// True unless Flutter reports the app as not resumed (null = starting).
  static bool _appIsResumed() {
    final state = WidgetsBinding.instance.lifecycleState;
    return state == null || state == AppLifecycleState.resumed;
  }
}

/// Wraps the [AuthRepository] so that a sign-in or a cleared session stops
/// location reporting at once: a fix is never sent for a signed-out captain
/// or carried over to the next account on the same device. Reporting starts
/// again only when the server confirms Available for the new session.
class LocationReportingAuthRepository implements AuthRepository {
  const LocationReportingAuthRepository(this._inner, this._reporter);

  final AuthRepository _inner;
  final CaptainLocationReporter _reporter;

  @override
  Future<bool> hasStoredSession() => _inner.hasStoredSession();

  @override
  Future<void> validateSession() => _inner.validateSession();

  @override
  Future<AppUser> getCurrentUser() => _inner.getCurrentUser();

  @override
  Future<void> signIn({required String username, required String password}) {
    _reporter.stop();
    return _inner.signIn(username: username, password: password);
  }

  @override
  Future<void> clearSession() {
    _reporter.stop();
    return _inner.clearSession();
  }
}
