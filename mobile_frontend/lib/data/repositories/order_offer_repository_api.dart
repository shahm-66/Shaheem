// OrderOfferRepository over `GET /captain/offers` and
// `POST /captain/offers/{offerId}/accept` (Slice C1, D-A117).

import 'dart:math';

import 'package:mobile_frontend/data/api/api_failure.dart';
import 'package:mobile_frontend/data/api/idempotency_key.dart';
import 'package:mobile_frontend/data/api/modules/captain_orders/captain_orders_api.dart';
import 'package:mobile_frontend/domain/entities/order_offer.dart';
import 'package:mobile_frontend/domain/errors/order_offer_exceptions.dart';
import 'package:mobile_frontend/domain/repositories/order_offer_repository.dart';

/// The server's private offers, in the order the server sent them:
///
/// - an offer card shows the store, destination area and full delivery fee;
///   no commission snapshot is sent in C1, so no earnings line is invented;
/// - acceptance carries an `Idempotency-Key` kept per offer while the
///   outcome is unknown, so a retry replays the same command (D-A56);
/// - `404` or `409 offer_unavailable` (expired, withdrawn, taken) →
///   [OrderOfferNoLongerAvailableException]; `409 captain_not_eligible` or
///   `403` → [OrderOfferRefusedException]; anything else leaves the outcome
///   unknown, and the active-order read reconciles it.
class OrderOfferRepositoryApi implements OrderOfferRepository {
  OrderOfferRepositoryApi(this._api, {Random? random})
    : _attempts = IdempotentAttempts<String>(random ?? Random.secure());

  final CaptainOrdersApi _api;
  final IdempotentAttempts<String> _attempts;

  @override
  Future<List<CaptainOrderOffer>> getEligibleOffers() async {
    try {
      final offers = await _api.getOffers();
      return [
        for (final o in offers)
          CaptainOrderOffer(
            id: o.offerId,
            orderId: o.orderId,
            merchantName: o.storeName,
            deliveryAreaName: o.destinationLabel,
            deliveryFeeFils: o.deliveryFeeFils,
          ),
      ];
    } on ApiConnectivityFailure {
      throw const OrderOfferNetworkUnavailableException();
    } on ApiFailure {
      throw const OrderOfferServiceUnavailableException();
    }
  }

  @override
  Future<void> acceptOffer(String offerId) async {
    final key = _attempts.keyFor(offerId);
    try {
      await _api.acceptOffer(offerId: offerId, idempotencyKey: key);
      _attempts.settle();
    } on ApiFailure catch (failure) {
      if (!isOutcomeUnknown(failure)) _attempts.settle();
      throw switch (failure) {
        ApiConnectivityFailure() =>
          const OrderOfferNetworkUnavailableException(),
        ApiProblem(status: 404) ||
        ApiProblem(
          status: 409,
          code: 'offer_unavailable',
        ) => const OrderOfferNoLongerAvailableException(),
        ApiProblem(status: 403) ||
        ApiProblem(
          status: 409,
          code: 'captain_not_eligible',
        ) => const OrderOfferRefusedException(),
        _ => const OrderOfferServiceUnavailableException(),
      };
    }
  }
}
