// OrderWorkflowRepository over the Slice C2 server routes (D-A90, D-A117).

import 'package:mobile_frontend/data/api/api_failure.dart';
import 'package:mobile_frontend/data/api/modules/captain_orders/captain_orders_api.dart';
import 'package:mobile_frontend/data/repositories/active_order_repository_api.dart';
import 'package:mobile_frontend/domain/entities/active_order.dart';
import 'package:mobile_frontend/domain/entities/order_workflow.dart';
import 'package:mobile_frontend/domain/errors/order_workflow_exceptions.dart';
import 'package:mobile_frontend/domain/repositories/order_workflow_repository.dart';

/// Only «وصلت للمتجر» has a server route so far
/// (`POST /captain/orders/{orderRef}/arrival`). Pickup, start of delivery,
/// completion and the outcome lookup have none yet (they need D-P47), so
/// they keep reporting "not configured" and send nothing.
///
/// Arrival carries the caller's operation key as its `Idempotency-Key`, so
/// a retry of the same tap replays the same command. Mapping:
/// - `404` (no longer assigned) or `409 order_cancelled` →
///   [OrderStateConflictException] (the app re-reads the active order);
/// - no answer → [OrderWorkflowNetworkUnavailableException];
/// - anything else → [OrderWorkflowServiceUnavailableException] (unknown
///   outcome; the active-order read reconciles it).
class OrderWorkflowRepositoryApi implements OrderWorkflowRepository {
  const OrderWorkflowRepositoryApi(this._api);

  final CaptainOrdersApi _api;

  @override
  Future<ActiveOrder> arriveAtPickup(
    OrderCommandTarget target, {
    required String operationKey,
  }) async {
    try {
      final dto = await _api.recordArrival(
        orderRef: target.orderId,
        idempotencyKey: operationKey,
      );
      return ActiveOrderRepositoryApi.toActiveOrder(dto);
    } on ApiConnectivityFailure {
      throw const OrderWorkflowNetworkUnavailableException();
    } on ApiProblem catch (problem) {
      throw switch (problem) {
        ApiProblem(status: 404) ||
        ApiProblem(
          status: 409,
          code: 'order_cancelled',
        ) => const OrderStateConflictException(),
        _ => const OrderWorkflowServiceUnavailableException(),
      };
    } on ApiFailure {
      throw const OrderWorkflowServiceUnavailableException();
    }
  }

  @override
  Future<ActiveOrder> confirmPickup(
    OrderCommandTarget target, {
    required String operationKey,
  }) async => throw const OrderWorkflowNotConfiguredException();

  @override
  Future<ActiveOrder> startDelivery(
    OrderCommandTarget target, {
    required String operationKey,
  }) async => throw const OrderWorkflowNotConfiguredException();

  @override
  Future<DeliveryCompletionReceipt> completeDelivery(
    OrderCommandTarget target, {
    required String operationKey,
  }) async => throw const OrderWorkflowNotConfiguredException();

  @override
  Future<OrderOutcome> getOrderOutcome(String orderId) async =>
      throw const OrderWorkflowNotConfiguredException();
}
