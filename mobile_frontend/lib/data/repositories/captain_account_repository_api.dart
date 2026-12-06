// CaptainAccountRepository over `GET /captain/profile` (rating only).

import 'package:mobile_frontend/data/api/api_failure.dart';
import 'package:mobile_frontend/data/api/modules/captain_profile/captain_profile_api.dart';
import 'package:mobile_frontend/domain/entities/captain_account.dart';
import 'package:mobile_frontend/domain/errors/captain_account_exceptions.dart';
import 'package:mobile_frontend/domain/repositories/captain_account_repository.dart';

/// The «حسابي» rating from the Captain's own profile (D-A86): the Admin's
/// current value, passed through unchanged (0 is a real rating; null = not
/// rated yet). The use case still validates the range.
///
/// Account deletion has **no server route** yet (D-P39 open), so
/// [requestAccountDeletion] keeps reporting "not configured" — nothing is
/// sent and nobody is signed out.
class CaptainAccountRepositoryApi implements CaptainAccountRepository {
  const CaptainAccountRepositoryApi(this._profileApi);

  final CaptainProfileApi _profileApi;

  @override
  Future<CaptainRating> getRating() async {
    try {
      final profile = await _profileApi.getProfile();
      return CaptainRating(value: profile.rating, ratedAt: profile.ratedAt);
    } on ApiConnectivityFailure {
      throw const CaptainAccountNetworkUnavailableException();
    } on ApiFailure {
      // Timeout, 5xx, an unreadable answer or an ended session: the rating
      // is unavailable (never "not rated"). A rejected session is cleared by
      // the session client and is caught again at the next startup check.
      throw const CaptainAccountServiceUnavailableException();
    }
  }

  @override
  Future<AccountDeletionStatus> requestAccountDeletion() async {
    throw const CaptainAccountBackendNotConfiguredException();
  }
}
