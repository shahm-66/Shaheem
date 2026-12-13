// The signed-in Captain's availability and location routes (Slice C1,
// D-A117): `GET|PUT /captain/availability` and `PUT /captain/location`.

import 'package:mobile_frontend/data/api/api_failure.dart';
import 'package:mobile_frontend/data/api/api_transport.dart';
import 'package:mobile_frontend/data/api/captain_api_session.dart';
import 'package:mobile_frontend/data/api/idempotency_key.dart';
import 'package:mobile_frontend/data/api/string_api.dart';

/// `CaptainAvailabilityDto`: the stored availability. `changed` is false
/// when the request repeated the current value.
class CaptainAvailabilityDto {
  const CaptainAvailabilityDto({
    required this.isAvailable,
    required this.changedAt,
    required this.changed,
  });

  /// Strict read: every field must be present with its JSON type.
  factory CaptainAvailabilityDto.fromJson(
    Map<String, dynamic> json,
    int status,
  ) {
    final isAvailable = json['isAvailable'];
    final changedAt = json['changedAt'];
    final changed = json['changed'];
    final parsedAt = changedAt is String ? DateTime.tryParse(changedAt) : null;
    if (isAvailable is! bool || parsedAt == null || changed is! bool) {
      throw ApiMalformedResponse(status);
    }
    return CaptainAvailabilityDto(
      isAvailable: isAvailable,
      changedAt: parsedAt,
      changed: changed,
    );
  }

  final bool isAvailable;
  final DateTime changedAt;
  final bool changed;
}

/// One device fix as the server expects it. [capturedAt] is device time; the
/// server keeps the newest sample per session and stamps its own receipt
/// time, which alone decides freshness for offers.
class CaptainLocationSample {
  const CaptainLocationSample({
    required this.latitude,
    required this.longitude,
    required this.accuracyMeters,
    required this.capturedAt,
  });

  final double latitude;
  final double longitude;
  final double accuracyMeters;
  final DateTime capturedAt;

  /// The request body. Coordinates are never logged by this layer.
  Map<String, Object> toJson() => {
    'latitude': latitude,
    'longitude': longitude,
    'accuracyMeters': accuracyMeters,
    'capturedAt': capturedAt.toUtc().toIso8601String(),
  };
}

/// Raw calls over the Captain session (one refresh and one retry on `401`,
/// see [CaptainApiSession.authorized]). Mapping to domain errors lives in
/// the repository adapters.
class CaptainTrackingApi {
  const CaptainTrackingApi(this._transport, this._session);

  final ShahmApiTransport _transport;
  final CaptainApiSession _session;

  /// `GET /captain/availability`.
  Future<CaptainAvailabilityDto> getAvailability() =>
      _session.authorized((token) async {
        final response = await _transport.send(
          'GET',
          StringApi.captainAvailability,
          headers: ShahmApiTransport.bearer(token),
        );
        return CaptainAvailabilityDto.fromJson(
          response.jsonObject(),
          response.statusCode,
        );
      });

  /// `PUT /captain/availability`, a business command: [idempotencyKey] must
  /// be reused when the same attempt is retried.
  Future<CaptainAvailabilityDto> setAvailability({
    required bool isAvailable,
    required String idempotencyKey,
  }) => _session.authorized((token) async {
    final response = await _transport.send(
      'PUT',
      StringApi.captainAvailability,
      headers: {
        ...ShahmApiTransport.bearer(token),
        idempotencyKeyHeader: idempotencyKey,
      },
      jsonBody: {'isAvailable': isAvailable},
    );
    return CaptainAvailabilityDto.fromJson(
      response.jsonObject(),
      response.statusCode,
    );
  });

  /// `PUT /captain/location`. Returns whether the server stored the sample
  /// (false = it already had a newer one for this session). No idempotency
  /// key: a repeated sample is harmless.
  Future<bool> reportLocation(CaptainLocationSample sample) =>
      _session.authorized((token) async {
        final response = await _transport.send(
          'PUT',
          StringApi.captainLocation,
          headers: ShahmApiTransport.bearer(token),
          jsonBody: sample.toJson(),
        );
        final accepted = response.jsonObject()['accepted'];
        if (accepted is! bool) throw ApiMalformedResponse(response.statusCode);
        return accepted;
      });
}
