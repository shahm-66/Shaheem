// The one rule deciding whether an offer may be accepted in the app.

import 'package:mobile_frontend/domain/entities/order_offer.dart';

/// Why an offer cannot be accepted from the app even though it is shown.
enum OfferAcceptBlock {
  /// Nothing blocks an informed acceptance.
  none,

  /// A scheduled offer: the approved process is a direct Admin-confirmed
  /// assignment with no in-app acceptance (D-A47 / D-A61). A different
  /// process needs an owner decision and a server contract first.
  scheduledAdminOnly,

  /// The commission snapshot is missing or inconsistent, so the captain
  /// could not see what they would earn.
  earningsMissing,
}

/// The acceptance rule shared by every surface that can accept an offer:
/// the foreground new-offer sheet and the Home offer card. Both ask
/// [blockFor], and `PendingOffersCubit.accept` asks it again, so the two
/// surfaces can never disagree.
///
/// By default an instant offer needs a complete earnings disclosure
/// ([CaptainOrderOffer.hasEarningsDisclosure]). A real order without one is
/// never acceptable, and the app never invents a zero commission.
///
/// [allowMissingEarningsForLocalTest] is the one exception. It lets the
/// approved local Slice C test flow accept offers when the server sends no
/// commission snapshot, which the C1 API does not send yet. The composition
/// root enables it only when a build-time flag asks for it **and** the API
/// origin is a local development host ([isLocalTestOrigin]) **and** the
/// build is not a release build. Its default is off. While it applies, the
/// surfaces say the earnings are unavailable rather than showing a number.
class OfferAcceptPolicy {
  /// The safe default: no exception.
  const OfferAcceptPolicy({this.allowMissingEarningsForLocalTest = false});

  /// Whether a missing commission snapshot is tolerated (local tests only).
  final bool allowMissingEarningsForLocalTest;

  /// Whether, and why not, [offer] may be accepted from the app.
  OfferAcceptBlock blockFor(CaptainOrderOffer offer) {
    if (offer.kind == OrderOfferKind.scheduled) {
      return OfferAcceptBlock.scheduledAdminOnly;
    }
    if (!offer.hasEarningsDisclosure && !allowMissingEarningsForLocalTest) {
      return OfferAcceptBlock.earningsMissing;
    }
    return OfferAcceptBlock.none;
  }

  /// True when [offer] is acceptable only because of the local-test
  /// exception, so the surfaces label it as having no earnings figure.
  bool acceptsWithoutEarnings(CaptainOrderOffer offer) =>
      allowMissingEarningsForLocalTest &&
      offer.kind == OrderOfferKind.instant &&
      !offer.hasEarningsDisclosure;

  /// Whether [origin] is a local development API: loopback (`localhost`,
  /// `127.0.0.1`, `::1`), a `.localhost` or `.test` name, or the Android
  /// emulator's host alias `10.0.2.2`. Any other host, hosted test
  /// instances included, never qualifies.
  static bool isLocalTestOrigin(Uri? origin) {
    final host = origin?.host.toLowerCase();
    if (host == null || host.isEmpty) return false;
    return host == 'localhost' ||
        host == '127.0.0.1' ||
        host == '::1' ||
        host == '10.0.2.2' ||
        host.endsWith('.localhost') ||
        host.endsWith('.test');
  }

  /// The policy for this build. [requested] is the build-time flag
  /// (`--dart-define=SHAHM_LOCAL_TEST_ACCEPT_WITHOUT_EARNINGS=true`),
  /// [apiOrigin] the configured API origin and [isRelease] whether this is a
  /// release build. The exception applies only when all three allow it.
  factory OfferAcceptPolicy.forBuild({
    required bool requested,
    required Uri? apiOrigin,
    required bool isRelease,
  }) => OfferAcceptPolicy(
    allowMissingEarningsForLocalTest:
        requested && !isRelease && isLocalTestOrigin(apiOrigin),
  );
}

/// [policy]'s answer for [offer]; the default policy has no exception.
OfferAcceptBlock offerAcceptBlock(
  CaptainOrderOffer offer, [
  OfferAcceptPolicy policy = const OfferAcceptPolicy(),
]) => policy.blockFor(offer);
