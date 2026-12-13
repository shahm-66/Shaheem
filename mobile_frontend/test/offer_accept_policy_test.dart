// The single offer-acceptance rule (OfferAcceptPolicy): the default blocks
// an offer without a complete earnings disclosure; the local-test exception
// needs an explicit flag, a local API origin and a non-release build.

import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_frontend/domain/entities/offer_accept_policy.dart';
import 'package:mobile_frontend/domain/entities/order_offer.dart';

/// A test offer; [commission] null means the server sent no snapshot.
CaptainOrderOffer offer({
  OrderOfferKind kind = OrderOfferKind.instant,
  OfferCommissionSnapshot? commission,
}) => CaptainOrderOffer(
  id: 'o1',
  kind: kind,
  merchantName: 'مطعم',
  deliveryAreaName: 'منطقة',
  deliveryFeeFils: 2500,
  commission: commission,
);

const snapshot = OfferCommissionSnapshot(
  amountFils: 500,
  rateBasisPoints: 2000,
);

void main() {
  group('blockFor', () {
    test('default: a complete snapshot is acceptable; a missing or '
        'inconsistent one is blocked; scheduled is always blocked', () {
      const policy = OfferAcceptPolicy();
      expect(
        policy.blockFor(offer(commission: snapshot)),
        OfferAcceptBlock.none,
      );
      expect(policy.blockFor(offer()), OfferAcceptBlock.earningsMissing);
      expect(
        policy.blockFor(
          offer(commission: const OfferCommissionSnapshot(amountFils: 500)),
        ),
        OfferAcceptBlock.earningsMissing,
      );
      expect(
        policy.blockFor(
          offer(kind: OrderOfferKind.scheduled, commission: snapshot),
        ),
        OfferAcceptBlock.scheduledAdminOnly,
      );
      expect(policy.acceptsWithoutEarnings(offer()), isFalse);
    });

    test('local-test exception: no snapshot is tolerated and labelled; a '
        'scheduled offer stays blocked; a real snapshot needs no label', () {
      const policy = OfferAcceptPolicy(allowMissingEarningsForLocalTest: true);
      expect(policy.blockFor(offer()), OfferAcceptBlock.none);
      expect(policy.acceptsWithoutEarnings(offer()), isTrue);
      expect(
        policy.acceptsWithoutEarnings(offer(commission: snapshot)),
        isFalse,
      );
      expect(
        policy.blockFor(offer(kind: OrderOfferKind.scheduled)),
        OfferAcceptBlock.scheduledAdminOnly,
      );
      // No zero commission is invented: the offer keeps no snapshot.
      expect(offer().netEarningsFils, isNull);
    });
  });

  group('forBuild', () {
    final local = Uri.parse('http://127.0.0.1:5147');

    test('the exception needs the flag, a local origin and a non-release '
        'build', () {
      bool allowed({
        required bool requested,
        Uri? origin,
        bool release = false,
      }) => OfferAcceptPolicy.forBuild(
        requested: requested,
        apiOrigin: origin,
        isRelease: release,
      ).allowMissingEarningsForLocalTest;
      expect(allowed(requested: true, origin: local), isTrue);
      expect(allowed(requested: false, origin: local), isFalse);
      expect(allowed(requested: true, origin: null), isFalse);
      expect(allowed(requested: true, origin: local, release: true), isFalse);
      expect(
        allowed(
          requested: true,
          origin: Uri.parse('https://shahm-staging.onrender.com'),
        ),
        isFalse,
      );
    });

    test('local origins: loopback, .localhost, .test and the Android '
        'emulator alias only', () {
      for (final host in [
        'http://localhost:5147',
        'http://127.0.0.1:5147',
        'http://[::1]:5147',
        'http://10.0.2.2:5147',
        'http://api.shahm.localhost',
        'http://api.shahm.test',
      ]) {
        expect(
          OfferAcceptPolicy.isLocalTestOrigin(Uri.parse(host)),
          isTrue,
          reason: host,
        );
      }
      for (final host in [
        'https://shahm.example.com',
        'http://192.168.1.10:5147',
        'https://staging.shahm.dev',
        'http://localhost.example.com',
      ]) {
        expect(
          OfferAcceptPolicy.isLocalTestOrigin(Uri.parse(host)),
          isFalse,
          reason: host,
        );
      }
      expect(OfferAcceptPolicy.isLocalTestOrigin(null), isFalse);
    });
  });
}
