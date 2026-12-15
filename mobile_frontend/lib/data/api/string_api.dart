// Every SHAHM API address the app uses: the build-time origin, the version
// prefix and one named path per endpoint, grouped by feature. Links to other
// apps, such as Google Maps, are not SHAHM endpoints and live with the
// feature that opens them (`PickupNavigationLauncher`).

/// The single list of SHAHM API routes.
///
/// Paths are relative to [apiPrefix] and start with `/`; `ApiConfig.endpoint`
/// joins origin, prefix, path and query exactly once. A path that takes an
/// id or reference is a method, and encodes that value here, so callers pass
/// it as received. HTTP verbs, headers and payloads stay in the feature APIs.
abstract final class StringApi {
  /// API origin supplied when the app is built, with
  /// `--dart-define=SHAHM_API_BASE_URL=<origin>`: scheme, host and optional
  /// port only. Empty when not set. `ApiConfig.baseUri` validates it.
  static const String baseUrl = String.fromEnvironment('SHAHM_API_BASE_URL');

  /// The versioned prefix of every path below.
  static const String apiPrefix = '/api/v1';

  // Authentication and session endpoints.

  /// `POST`: signs in.
  static const String login = '/auth/login';

  /// `POST`: rotates the refresh token.
  static const String refresh = '/auth/refresh';

  /// `POST`: revokes the current session.
  static const String logout = '/auth/logout';

  /// `GET`: the signed-in account.
  static const String me = '/auth/me';

  // Captain registration endpoints.

  /// `POST`: submits a registration request.
  static const String registrationRequests = '/captain/registration-requests';

  /// `GET`: the status of one registration request.
  static String registrationStatus(String requestId) =>
      '$registrationRequests/${_segment(requestId)}/status';

  // Captain profile endpoints.

  /// `GET`: the signed-in Captain's profile and rating.
  static const String captainProfile = '/captain/profile';

  // Captain availability and location endpoints.

  /// `GET` reads the availability for new offers; `PUT` changes it.
  static const String captainAvailability = '/captain/availability';

  /// `PUT`: reports the device location.
  static const String captainLocation = '/captain/location';

  // Captain offer endpoints.

  /// `GET`: the Captain's open private offers.
  static const String captainOffers = '/captain/offers';

  /// `POST`: accepts one offer.
  static String acceptOffer(String offerId) =>
      '$captainOffers/${_segment(offerId)}/accept';

  // Captain order endpoints.

  /// `GET`: the order of the live assignment.
  static const String activeOrder = '/captain/orders/active';

  /// `POST`: records the first arrival at the pickup. [orderRef] is the
  /// order's id or display number.
  static String orderArrival(String orderRef) =>
      '/captain/orders/${_segment(orderRef)}/arrival';

  /// Encodes one dynamic path segment, so a `/`, `?` or space in a value
  /// cannot change the route.
  static String _segment(String value) => Uri.encodeComponent(value);
}
