// ActiveOrderRepository over `GET /captain/orders/active` (Slice C1,
// D-A73 recovery, D-A117).

import 'package:mobile_frontend/data/api/api_failure.dart';
import 'package:mobile_frontend/data/api/modules/captain_orders/captain_orders_api.dart';
import 'package:mobile_frontend/domain/entities/active_order.dart';
import 'package:mobile_frontend/domain/errors/order_exceptions.dart';
import 'package:mobile_frontend/domain/repositories/active_order_repository.dart';

/// The server's active order, passed through unchanged. `204` → null (the
/// server confirmed none); a failure is never "no order".
///
/// The pickup point is the merchant's (the destination is only an area
/// label). An unknown server status maps to [ActiveOrderStatus.unknown] so
/// the page shows a safe fallback instead of guessing a stage.
class ActiveOrderRepositoryApi implements ActiveOrderRepository {
  const ActiveOrderRepositoryApi(this._api);

  final CaptainOrdersApi _api;

  @override
  Future<ActiveOrder?> getActiveOrder() async {
    try {
      final dto = await _api.getActiveOrder();
      return dto == null ? null : toActiveOrder(dto);
    } on ApiConnectivityFailure {
      throw const OrderNetworkUnavailableException();
    } on ApiFailure {
      throw const OrderServiceUnavailableException();
    }
  }

  /// Maps the assigned captain's order view to the domain entity.
  static ActiveOrder toActiveOrder(CaptainOrderDto dto) => ActiveOrder(
    orderId: dto.orderId,
    orderNumber: dto.orderNumber,
    restaurantName: dto.storeName,
    status: switch (dto.status) {
      'accepted' => ActiveOrderStatus.accepted,
      'heading_to_pickup' => ActiveOrderStatus.headingToPickup,
      'picked_up' => ActiveOrderStatus.pickedUp,
      'on_the_way' => ActiveOrderStatus.onTheWay,
      _ => ActiveOrderStatus.unknown,
    },
    pickupLocation: switch ((dto.pickupLatitude, dto.pickupLongitude)) {
      (final latitude?, final longitude?) => GeoPoint(
        latitude: latitude,
        longitude: longitude,
      ),
      _ => null,
    },
    deliveryAreaName: dto.destinationLabel,
    customerName: dto.customerName,
    customerPhone: dto.customerPhone,
    deliveryNotes: dto.deliveryNotes,
    deliveryFeeFils: dto.deliveryFeeFils,
    goodsAmountFils: dto.goodsAmountFils,
    pickupArrivedAt: dto.pickupArrivedAt,
  );
}
