// The signed-in Captain's own profile route (`GET /captain/profile`).

import 'package:mobile_frontend/data/api/api_failure.dart';
import 'package:mobile_frontend/data/api/api_transport.dart';
import 'package:mobile_frontend/data/api/captain_api_session.dart';
import 'package:mobile_frontend/data/api/string_api.dart';

/// `CaptainProfileDto`. Only the fields the app reads today are kept; the
/// server never sends the Admin notes (D-A86).
class CaptainProfileDto {
  const CaptainProfileDto({
    required this.userId,
    required this.fullName,
    required this.phoneNumber,
    this.rating,
    this.ratedAt,
  });

  /// Strict read. `rating` may arrive as a JSON number or a numeric string
  /// (the API's number handling allows both); null = not rated yet.
  factory CaptainProfileDto.fromJson(Map<String, dynamic> json, int status) {
    final userId = json['userId'];
    final fullName = json['fullName'];
    final phone = json['phoneNumber'];
    if (userId is! String || fullName is! String || phone is! String) {
      throw ApiMalformedResponse(status);
    }
    if (!json.containsKey('rating')) throw ApiMalformedResponse(status);
    final raw = json['rating'];
    final double? rating = switch (raw) {
      null => null,
      final num n => n.toDouble(),
      final String s =>
        double.tryParse(s) ?? (throw ApiMalformedResponse(status)),
      _ => throw ApiMalformedResponse(status),
    };
    final ratedAt = json['ratedAt'];
    return CaptainProfileDto(
      userId: userId,
      fullName: fullName,
      phoneNumber: phone,
      rating: rating,
      ratedAt: ratedAt is String ? DateTime.tryParse(ratedAt) : null,
    );
  }

  final String userId;
  final String fullName;
  final String phoneNumber;
  final double? rating;
  final DateTime? ratedAt;
}

/// Reads `GET /captain/profile` through the Captain session (one refresh
/// and one retry on `401`, see [CaptainApiSession.authorized]).
class CaptainProfileApi {
  const CaptainProfileApi(this._transport, this._session);

  final ShahmApiTransport _transport;
  final CaptainApiSession _session;

  Future<CaptainProfileDto> getProfile() => _session.authorized((token) async {
    final response = await _transport.send(
      'GET',
      StringApi.captainProfile,
      headers: ShahmApiTransport.bearer(token),
    );
    return CaptainProfileDto.fromJson(
      response.jsonObject(),
      response.statusCode,
    );
  });
}
