// Captain self-registration routes of the SHAHM API (D-A103).

import 'package:mobile_frontend/data/api/api_failure.dart';
import 'package:mobile_frontend/data/api/api_transport.dart';
import 'package:mobile_frontend/data/api/idempotency_key.dart';
import 'package:mobile_frontend/data/api/string_api.dart';

/// The status a registration request reports: `{requestId, status,
/// submittedAt, decidedAt}`. The submit receipt has the same core fields.
class CaptainRegistrationStatusDto {
  const CaptainRegistrationStatusDto({
    required this.requestId,
    required this.status,
    required this.submittedAt,
    this.decidedAt,
  });

  /// Strict read; anything off-contract is [ApiMalformedResponse].
  factory CaptainRegistrationStatusDto.fromJson(
    Map<String, dynamic> json,
    int statusCode,
  ) {
    final requestId = json['requestId'];
    final status = json['status'];
    final submittedAt = DateTime.tryParse('${json['submittedAt']}');
    final decided = json['decidedAt'];
    if (requestId is! String ||
        requestId.isEmpty ||
        status is! String ||
        !const {'pending', 'approved', 'rejected'}.contains(status) ||
        submittedAt == null) {
      throw ApiMalformedResponse(statusCode);
    }
    return CaptainRegistrationStatusDto(
      requestId: requestId,
      status: status,
      submittedAt: submittedAt,
      decidedAt: decided is String ? DateTime.tryParse(decided) : null,
    );
  }

  final String requestId;

  /// `pending`, `approved` or `rejected`.
  final String status;
  final DateTime submittedAt;
  final DateTime? decidedAt;
}

/// `POST /captain/registration-requests` and
/// `GET /captain/registration-requests/{id}/status` — anonymous routes
/// proven by `X-Shahm-Registration-Proof`. Raw calls only: the attempt
/// (operation id + proof reuse), storage and error mapping live in
/// `CaptainRegistrationRepositoryApi`.
class CaptainRegistrationApi {
  const CaptainRegistrationApi(this._transport);

  static const String proofHeader = 'X-Shahm-Registration-Proof';
  static const String operationHeader = idempotencyKeyHeader;

  final ShahmApiTransport _transport;

  /// Submits the four fields. A new request answers `201`; anything else
  /// in 2xx is off-contract.
  Future<CaptainRegistrationStatusDto> submit({
    required String fullName,
    required String phoneNumber,
    required String username,
    required String password,
    required String operationId,
    required String proof,
  }) async {
    final response = await _transport.send(
      'POST',
      StringApi.registrationRequests,
      headers: {operationHeader: operationId, proofHeader: proof},
      jsonBody: {
        'fullName': fullName,
        'phoneNumber': phoneNumber,
        'username': username,
        'password': password,
      },
    );
    if (response.statusCode != 201) {
      throw ApiMalformedResponse(response.statusCode);
    }
    return CaptainRegistrationStatusDto.fromJson(
      response.jsonObject(),
      response.statusCode,
    );
  }

  /// Reads the request's status with its proof.
  Future<CaptainRegistrationStatusDto> status({
    required String requestId,
    required String proof,
  }) async {
    final response = await _transport.send(
      'GET',
      StringApi.registrationStatus(requestId),
      headers: {proofHeader: proof},
    );
    if (response.statusCode != 200) {
      throw ApiMalformedResponse(response.statusCode);
    }
    return CaptainRegistrationStatusDto.fromJson(
      response.jsonObject(),
      response.statusCode,
    );
  }
}
