// Foreground-only device location for the local coordinated trial (D-A117):
// the availability permission checks and the current fix.

import 'package:location/location.dart' as loc;
import 'package:mobile_frontend/domain/entities/active_order.dart';
import 'package:mobile_frontend/domain/entities/captain_availability.dart';
import 'package:mobile_frontend/domain/errors/order_exceptions.dart';
import 'package:mobile_frontend/domain/repositories/availability_permission_gateway.dart';
import 'package:mobile_frontend/domain/repositories/captain_location_repository.dart';
import 'package:permission_handler/permission_handler.dart' as ph;

/// The foreground location permission as this app understands it.
enum ForegroundLocationPermission {
  /// Precise location while the app is in use.
  precise,

  /// Only approximate location (iOS 14+ "Precise: Off", Android coarse):
  /// the captain must turn precise location on in the settings.
  approximate,

  /// Not asked yet, or refused once (a prompt may still be shown).
  denied,

  /// Refused for good: only the settings can change it.
  deniedForever,
}

/// One device fix with what the server needs to judge it.
class DeviceLocationFix {
  const DeviceLocationFix({
    required this.latitude,
    required this.longitude,
    required this.accuracyMeters,
    required this.capturedAt,
  });

  final double latitude;
  final double longitude;

  /// Horizontal accuracy radius in metres (> 0).
  final double accuracyMeters;

  /// When the device took the fix (device clock).
  final DateTime capturedAt;
}

/// The platform calls used here, behind an interface so tests can fake
/// them. [PluginDeviceLocationPlatform] is the real one.
abstract interface class DeviceLocationPlatform {
  Future<bool> serviceEnabled();

  /// Shows the system dialog to turn location services on (Android); iOS
  /// cannot, so it returns the current state.
  Future<bool> requestService();

  Future<ForegroundLocationPermission> permission();

  /// Shows the system prompt for **foreground** location.
  Future<ForegroundLocationPermission> requestPermission();

  /// The current fix, or null when the platform gave an incomplete one.
  Future<DeviceLocationFix?> currentFix();

  Future<bool> openSettings();
}

/// [DeviceLocationPlatform] over the approved `location` and
/// `permission_handler` packages (D-A57). Never asks for background
/// location.
class PluginDeviceLocationPlatform implements DeviceLocationPlatform {
  PluginDeviceLocationPlatform([loc.Location? location])
    : _location = location ?? loc.Location();

  final loc.Location _location;

  @override
  Future<bool> serviceEnabled() => _location.serviceEnabled();

  @override
  Future<bool> requestService() => _location.requestService();

  @override
  Future<ForegroundLocationPermission> permission() async =>
      _map(await _location.hasPermission());

  @override
  Future<ForegroundLocationPermission> requestPermission() async =>
      _map(await _location.requestPermission());

  @override
  Future<DeviceLocationFix?> currentFix() async {
    final data = await _location.getLocation();
    final lat = data.latitude;
    final lng = data.longitude;
    final accuracy = data.accuracy;
    if (accuracy == null || accuracy <= 0) {
      return null;
    }
    final time = data.time;
    return DeviceLocationFix(
      latitude: lat,
      longitude: lng,
      accuracyMeters: accuracy,
      capturedAt: time == null
          ? DateTime.now().toUtc()
          : DateTime.fromMillisecondsSinceEpoch(time.round(), isUtc: true),
    );
  }

  @override
  Future<bool> openSettings() => ph.openAppSettings();

  static ForegroundLocationPermission _map(loc.PermissionStatus status) =>
      switch (status) {
        loc.PermissionStatus.granted => ForegroundLocationPermission.precise,
        loc.PermissionStatus.grantedLimited =>
          ForegroundLocationPermission.approximate,
        loc.PermissionStatus.denied => ForegroundLocationPermission.denied,
        loc.PermissionStatus.deniedForever =>
          ForegroundLocationPermission.deniedForever,
      };
}

/// Availability prerequisites and the current location for the local
/// coordinated trial (D-A117): only location services and precise
/// foreground location are enforced. Background location and notifications
/// are reported as `notConfigured` and are **not** enforced (never reported
/// as granted). Prompts appear only from [requestMissing], which the Home
/// cubit calls after the captain read the rationale and tapped.
class ForegroundLocationGateway
    implements AvailabilityPermissionGateway, CaptainLocationRepository {
  ForegroundLocationGateway(this._platform);

  final DeviceLocationPlatform _platform;

  @override
  Future<AvailabilityPrerequisites> check() async {
    final service = await _platform.serviceEnabled();
    final permission = await _platform.permission();
    return _prerequisites(service, permission);
  }

  @override
  Future<AvailabilityPrerequisites> requestMissing() async {
    var service = await _platform.serviceEnabled();
    if (!service) service = await _platform.requestService();
    var permission = await _platform.permission();
    if (permission == ForegroundLocationPermission.denied) {
      permission = await _platform.requestPermission();
    }
    return _prerequisites(service, permission);
  }

  @override
  Future<bool> openSettings() => _platform.openSettings();

  /// Reads one fix without prompting. Throws
  /// [LocationPermissionDeniedException] when the permission or the
  /// service is off, and [LocationUnavailableException] when no usable fix
  /// arrives.
  @override
  Future<GeoPoint> getCurrentLocation() async {
    final fix = await currentFix();
    return GeoPoint(latitude: fix.latitude, longitude: fix.longitude);
  }

  /// Like [getCurrentLocation] but keeps the accuracy and capture time the
  /// server needs (used by the location reporter).
  Future<DeviceLocationFix> currentFix() async {
    if (!await _platform.serviceEnabled() ||
        await _platform.permission() != ForegroundLocationPermission.precise) {
      throw const LocationPermissionDeniedException();
    }
    final DeviceLocationFix? fix;
    try {
      fix = await _platform.currentFix();
    } on Object {
      throw const LocationUnavailableException();
    }
    if (fix == null ||
        !GeoPoint(latitude: fix.latitude, longitude: fix.longitude).isValid) {
      throw const LocationUnavailableException();
    }
    return fix;
  }

  static AvailabilityPrerequisites _prerequisites(
    bool service,
    ForegroundLocationPermission permission,
  ) => AvailabilityPrerequisites({
    AvailabilityRequirement.locationService: service
        ? RequirementStatus.granted
        : RequirementStatus.serviceDisabled,
    AvailabilityRequirement.preciseLocation: switch (permission) {
      ForegroundLocationPermission.precise => RequirementStatus.granted,
      // Approximate only: no prompt can upgrade it, so the captain is
      // sent to the settings, like a permanent refusal.
      ForegroundLocationPermission.approximate =>
        RequirementStatus.permanentlyDenied,
      ForegroundLocationPermission.denied => RequirementStatus.denied,
      ForegroundLocationPermission.deniedForever =>
        RequirementStatus.permanentlyDenied,
    },
    AvailabilityRequirement.backgroundLocation: RequirementStatus.notConfigured,
    AvailabilityRequirement.notifications: RequirementStatus.notConfigured,
  }, required: AvailabilityPrerequisites.foregroundLocationOnly);
}
