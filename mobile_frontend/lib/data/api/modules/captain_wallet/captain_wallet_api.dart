import 'package:mobile_frontend/data/api/api_failure.dart';
import 'package:mobile_frontend/data/api/api_transport.dart';
import 'package:mobile_frontend/data/api/captain_api_session.dart';
import 'package:mobile_frontend/domain/entities/wallet.dart';

class CaptainWalletApi {
  const CaptainWalletApi(this._transport, this._session);

  final ShahmApiTransport _transport;
  final CaptainApiSession _session;

  Future<WalletOverview> getWallet() => _session.authorized((token) async {
    final response = await _transport.send(
      'GET',
      '/captain/wallet',
      headers: ShahmApiTransport.bearer(token),
    );
    final failure = ApiMalformedResponse(response.statusCode);
    if (response.statusCode != 200) throw failure;
    final json = response.jsonObject();

    int exactFils(Object? raw) {
      if (raw is! String) throw failure;
      final amount = int.tryParse(raw, radix: 10);
      if (amount == null || amount.toString() != raw) throw failure;
      return amount;
    }

    String? optionalText(Object? raw) => switch (raw) {
      null => null,
      String text => text,
      _ => throw failure,
    };

    final debits = json['debits'];
    if (debits is! List) throw failure;
    return WalletOverview(
      summary: WalletSummary(balanceFils: exactFils(json['balanceFilsExact'])),
      debits: List<WalletCommissionDebit>.unmodifiable(
        debits.map((entry) {
          if (entry is! Map<String, dynamic>) throw failure;
          final id = entry['id'];
          final rawTime = entry['debitedAt'];
          final time = rawTime is String ? DateTime.tryParse(rawTime) : null;
          final rawCommission = entry['commissionFilsExact'];
          final commission = rawCommission is String
              ? BigInt.tryParse(rawCommission, radix: 10)
              : null;
          if (id is! String ||
              id.isEmpty ||
              time == null ||
              !time.isUtc ||
              commission == null ||
              commission.isNegative ||
              commission.toString() != rawCommission) {
            throw failure;
          }
          return WalletCommissionDebit.exact(
            id: id,
            debitedAt: time,
            commissionFils: commission,
            orderId: optionalText(entry['orderId']),
            merchantName: optionalText(entry['merchantName']),
            deliveryAreaName: optionalText(entry['deliveryAreaName']),
          );
        }),
      ),
      serverWindowApplied: true,
    );
  });
}
