import 'package:mobile_frontend/data/api/api_failure.dart';
import 'package:mobile_frontend/data/api/modules/captain_wallet/captain_wallet_api.dart';
import 'package:mobile_frontend/domain/entities/wallet.dart';
import 'package:mobile_frontend/domain/errors/wallet_exceptions.dart';
import 'package:mobile_frontend/domain/repositories/wallet_repository.dart';

class WalletRepositoryApi implements WalletRepository {
  const WalletRepositoryApi(this._api);

  final CaptainWalletApi _api;

  @override
  Future<WalletOverview> getWallet({required DateTime historySinceUtc}) async {
    try {
      return await _api.getWallet();
    } on ApiConnectivityFailure {
      throw const WalletNetworkUnavailableException();
    } on ApiSessionExpired {
      throw const WalletSessionEndedException();
    } on ApiProblem catch (problem) {
      // Only the API's own `not_found` proves a missing wallet; a proxy's
      // bare 404 and the Staging gate's 403 are service problems.
      if (problem.status == 404 && problem.code == 'not_found') {
        throw const WalletMissingException();
      }
      if (problem.status == 403 && !problem.isTeamAccessDenied) {
        throw const WalletAccessDeniedException();
      }
      throw const WalletServiceUnavailableException();
    } on ApiFailure {
      throw const WalletServiceUnavailableException();
    }
  }

  @override
  Future<CaptainDeliveryStatistics> getDeliveryStatistics() async {
    throw const WalletBackendNotConfiguredException();
  }
}
