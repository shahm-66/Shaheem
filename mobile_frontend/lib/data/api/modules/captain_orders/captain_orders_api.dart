// The signed-in Captain's offers and active order (Slice C1, D-A117):
// `GET /captain/offers`, `POST /captain/offers/{offerId}/accept` and
// `GET /captain/orders/active`.

import 'package:mobile_frontend/data/api/api_failure.dart';
import 'package:mobile_frontend/data/api/api_transport.dart';
import 'package:mobile_frontend/data/api/captain_api_session.dart';
import 'package:mobile_frontend/data/api/idempotency_key.dart';
import 'package:mobile_frontend/data/api/string_api.dart';

/// Reads a required string or throws [ApiMalformedResponse].
String _text(Map<String, dynamic> json, String key, int status) {
  final value = json[key];
  if (value is! String) throw ApiMalformedResponse(status);
  return value;
}

/// Reads a required whole number (JSON numbers only) or throws.
int _int(Map<String, dynamic> json, String key, int status) {
  final value = json[key];
  if (value is int) return value;
  if (value is double && value == value.truncateToDouble()) {
    return value.toInt();
  }
  throw ApiMalformedResponse(status);
}

/// Reads an optional string: absent or null → null; another type throws.
String? _optionalText(Map<String, dynamic> json, String key, int status) {
  final value = json[key];
  if (value == null || value is String) return value as String?;
  throw ApiMalformedResponse(status);
}

/// `CaptainOfferDto`: one open private offer for this captain. It carries
/// no customer details and no goods total (those come only with the
/// assignment).
class CaptainOfferDto {
  const CaptainOfferDto({
    required this.offerId,
    required this.orderId,
    required this.orderNumber,
    required this.storeName,
    required this.destinationLabel,
    required this.deliveryFeeFils,
    required this.expiresAt,
    required this.remainingSeconds,
  });

  /// Strict read of one list item.
  factory CaptainOfferDto.fromJson(Map<String, dynamic> json, int status) {
    final expiresAt = DateTime.tryParse(_text(json, 'expiresAt', status));
    if (expiresAt == null) throw ApiMalformedResponse(status);
    return CaptainOfferDto(
      offerId: _text(json, 'offerId', status),
      orderId: _text(json, 'orderId', status),
      orderNumber: _text(json, 'orderNumber', status),
      storeName: _text(json, 'storeName', status),
      destinationLabel: _text(json, 'destinationLabel', status),
      deliveryFeeFils: _int(json, 'deliveryFeeFils', status),
      expiresAt: expiresAt,
      remainingSeconds: _int(json, 'remainingSeconds', status),
    );
  }

  final String offerId;
  final String orderId;
  final String orderNumber;
  final String storeName;
  final String destinationLabel;
  final int deliveryFeeFils;

  /// Server time at which the offer expires; the server alone decides.
  final DateTime expiresAt;

  /// Seconds left when the server answered (display only).
  final int remainingSeconds;
}

/// `CaptainOrderDto`: the assigned captain's view of an order.
class CaptainOrderDto {
  const CaptainOrderDto({
    required this.orderId,
    required this.orderNumber,
    required this.status,
    required this.storeName,
    required this.destinationLabel,
    required this.deliveryFeeFils,
    this.pickupLatitude,
    this.pickupLongitude,
    this.customerName,
    this.customerPhone,
    this.deliveryNotes,
    this.goodsAmountFils,
    this.pickupArrivedAt,
  });

  /// Strict read, except the pickup point: a missing or malformed one becomes
  /// null, because an active order must stay visible when only navigation is
  /// impossible. `goodsAmountFils` must be present (null = not added);
  /// `pickupArrivedAt` is optional (null until the first arrival).
  factory CaptainOrderDto.fromJson(Map<String, dynamic> json, int status) {
    final pickup = json['pickup'];
    final lat = pickup is Map<String, dynamic> ? pickup['latitude'] : null;
    final lng = pickup is Map<String, dynamic> ? pickup['longitude'] : null;
    final hasPoint = lat is num && lng is num;
    if (!json.containsKey('goodsAmountFils')) {
      throw ApiMalformedResponse(status);
    }
    final goods = json['goodsAmountFils'];
    final arrived = _optionalText(json, 'pickupArrivedAt', status);
    final arrivedAt = arrived == null ? null : DateTime.tryParse(arrived);
    if (arrived != null && arrivedAt == null) {
      throw ApiMalformedResponse(status);
    }
    return CaptainOrderDto(
      orderId: _text(json, 'orderId', status),
      orderNumber: _text(json, 'orderNumber', status),
      status: _text(json, 'status', status),
      storeName: _text(json, 'storeName', status),
      pickupLatitude: hasPoint ? lat.toDouble() : null,
      pickupLongitude: hasPoint ? lng.toDouble() : null,
      destinationLabel: _text(json, 'destinationLabel', status),
      deliveryFeeFils: _int(json, 'deliveryFeeFils', status),
      customerName: _optionalText(json, 'customerName', status),
      customerPhone: _optionalText(json, 'customerPhone', status),
      deliveryNotes: _optionalText(json, 'deliveryNotes', status),
      goodsAmountFils: goods == null
          ? null
          : _int(json, 'goodsAmountFils', status),
      pickupArrivedAt: arrivedAt,
    );
  }

  final String orderId;
  final String orderNumber;

  /// Server status, for example `accepted` or `picked_up`.
  final String status;
  final String storeName;

  /// The merchant's point: both values, or both null when the server sent
  /// no readable point.
  final double? pickupLatitude;
  final double? pickupLongitude;

  final String destinationLabel;
  final int deliveryFeeFils;
  final String? customerName;
  final String? customerPhone;
  final String? deliveryNotes;
  final int? goodsAmountFils;

  /// Server time of the first arrival at the pickup (Slice C2), or null.
  final DateTime? pickupArrivedAt;
}

/// Raw calls over the Captain session (one refresh and one retry on `401`,
/// see [CaptainApiSession.authorized]). Mapping to domain errors lives in
/// the repository adapters.
class CaptainOrdersApi {
  const CaptainOrdersApi(this._transport, this._session);

  final ShahmApiTransport _transport;
  final CaptainApiSession _session;

  /// `GET /captain/offers`: this captain's open, unexpired offers.
  Future<List<CaptainOfferDto>> getOffers() =>
      _session.authorized((token) async {
        final response = await _transport.send(
          'GET',
          StringApi.captainOffers,
          headers: ShahmApiTransport.bearer(token),
        );
        return [
          for (final item in response.jsonList())
            if (item is Map<String, dynamic>)
              CaptainOfferDto.fromJson(item, response.statusCode)
            else
              throw ApiMalformedResponse(response.statusCode),
        ];
      });

  /// `POST /captain/offers/{offerId}/accept`, a business command:
  /// [idempotencyKey] must be reused when the same attempt is retried.
  Future<CaptainOrderDto> acceptOffer({
    required String offerId,
    required String idempotencyKey,
  }) => _session.authorized((token) async {
    final response = await _transport.send(
      'POST',
      StringApi.acceptOffer(offerId),
      headers: {
        ...ShahmApiTransport.bearer(token),
        idempotencyKeyHeader: idempotencyKey,
      },
    );
    return CaptainOrderDto.fromJson(response.jsonObject(), response.statusCode);
  });

  /// `POST /captain/orders/{orderRef}/arrival` (Slice C2): records the
  /// first arrival at the pickup; a repeat returns the first time. A
  /// business command: [idempotencyKey] must be reused on a retry.
  Future<CaptainOrderDto> recordArrival({
    required String orderRef,
    required String idempotencyKey,
  }) => _session.authorized((token) async {
    final response = await _transport.send(
      'POST',
      StringApi.orderArrival(orderRef),
      headers: {
        ...ShahmApiTransport.bearer(token),
        idempotencyKeyHeader: idempotencyKey,
      },
    );
    return CaptainOrderDto.fromJson(response.jsonObject(), response.statusCode);
  });

  /// `GET /captain/orders/active`: the order of the live assignment, or
  /// null when the server answers `204` (no active order).
  Future<CaptainOrderDto?> getActiveOrder() => _session.authorized((
    token,
  ) async {
    final response = await _transport.send(
      'GET',
      StringApi.activeOrder,
      headers: ShahmApiTransport.bearer(token),
    );
    if (response.statusCode == 204) return null;
    if (response.statusCode != 200) {
      throw ApiMalformedResponse(response.statusCode);
    }
    return CaptainOrderDto.fromJson(response.jsonObject(), response.statusCode);
  });
}
