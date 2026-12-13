// Tests for the Current Order destination: the use cases, the Cubit, and
// the full flow through the real app (MainApp + router) with injected
// fakes. Orders and coordinates exist only in these tests.

import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mobile_frontend/data/repositories/active_order_repository_placeholder.dart';
import 'package:mobile_frontend/domain/entities/active_order.dart';
import 'package:mobile_frontend/domain/errors/order_exceptions.dart';
import 'package:mobile_frontend/domain/use_cases/get_active_order.dart';
import 'package:mobile_frontend/main.dart';
import 'package:mobile_frontend/util/routes/routes_string.dart';
import 'package:mobile_frontend/view/app_state/session/app_session_cubit.dart';
import 'package:mobile_frontend/view/navigation/app_nav_bar.dart';
import 'package:mobile_frontend/view/screens/authentication/sign_in/view/login_screen.dart';
import 'package:mobile_frontend/view/screens/current_order_screen/cubit/current_order_cubit.dart';
import 'package:mobile_frontend/view/screens/current_order_screen/view/current_order_screen.dart';
import 'package:mobile_frontend/view/screens/current_order_screen/widget/active_order_pickup_view.dart';
import 'package:mobile_frontend/view/screens/home_screen/view/home_screen.dart';
import 'package:mobile_frontend/view/widget/navigation/main_navigation_bar.dart';
import 'package:phosphor_icons/phosphor_icons.dart';

import 'fakes.dart';
import 'test_app.dart';

void main() {
  late FakeActiveOrderRepository orders;

  setUp(() {
    orders = FakeActiveOrderRepository();
  });

  group('GeoPoint.isValid', () {
    test('valid means finite, within the geographic ranges and not (0, 0)', () {
      expect(testPickup.isValid, isTrue);
      // (0, 0) is approved as invalid for SHAHM service (D-A62/D-P31,
      // applied 2026-11-22 with D-A81). The service-area check itself stays
      // on the server.
      expect(const GeoPoint(latitude: 0, longitude: 0).isValid, isFalse);
      expect(const GeoPoint(latitude: -90, longitude: 180).isValid, isTrue);
      for (final bad in const [
        GeoPoint(latitude: 91, longitude: 35),
        GeoPoint(latitude: 31, longitude: 181),
        GeoPoint(latitude: double.nan, longitude: 35),
        GeoPoint(latitude: 31, longitude: double.infinity),
      ]) {
        expect(bad.isValid, isFalse);
      }
    });
  });

  group('GetActiveOrder', () {
    Future<ActiveOrderResult> run() => GetActiveOrder(orders)();

    test('found / none come straight from the repository', () async {
      expect(await run(), isA<ActiveOrderNone>());
      orders.order = testActiveOrder;
      final result = await run();
      expect((result as ActiveOrderFound).order.orderId, 'order-42');
    });

    test('every failure stays distinct from "no active order"', () async {
      orders.error = const OrderBackendNotConfiguredException();
      expect(await run(), isA<ActiveOrderNotConfigured>());
      orders.error = const OrderNetworkUnavailableException();
      expect(await run(), isA<ActiveOrderNoInternet>());
      orders.error = const OrderServiceUnavailableException();
      expect(await run(), isA<ActiveOrderServiceUnavailable>());
      orders.error = StateError('boom');
      expect(await run(), isA<ActiveOrderFailure>());
    });

    test('a repository that never answers times out as unavailable', () async {
      orders.pending = Completer<void>();
      final result = await GetActiveOrder(
        orders,
        timeout: const Duration(milliseconds: 10),
      )();
      expect(result, isA<ActiveOrderServiceUnavailable>());
    });

    test('production placeholders report "not configured", never data', () {
      expect(
        const ActiveOrderRepositoryPlaceholder().getActiveOrder(),
        throwsA(isA<OrderBackendNotConfiguredException>()),
      );
    });
  });

  group('CurrentOrderCubit', () {
    late CurrentOrderCubit cubit;

    setUp(() {
      cubit = CurrentOrderCubit(GetActiveOrder(orders));
    });
    tearDown(() => cubit.close());

    test('starts idle without asking anything', () {
      expect(cubit.state, isA<CurrentOrderInitial>());
      expect(cubit.state.hasActiveOrder, isFalse);
      expect(orders.calls, 0);
    });

    test('load while loading is ignored (no overlapping lookups)', () async {
      orders.pending = Completer<void>();
      final first = cubit.load();
      expect(cubit.state, isA<CurrentOrderLoading>());
      // Later calls join the running lookup (same future), no new request.
      expect(identical(cubit.load(), first), isTrue);
      unawaited(cubit.load());
      expect(orders.calls, 1);
      orders.pending!.complete();
      await first;
      expect(cubit.state, isA<CurrentOrderEmpty>());
    });

    test('active order → active state with its navigation target', () async {
      orders.order = testActiveOrder;
      await cubit.load();
      final state = cubit.state as CurrentOrderActive;
      expect(state.order.orderId, 'order-42');
      expect(state.pickup, same(testPickup));
      expect(state.canNavigateToPickup, isTrue);
      expect(state.hasActiveOrder, isTrue);
    });

    test(
      'missing or malformed coordinates: still active, no navigation',
      () async {
        for (final pickup in const [
          null,
          GeoPoint(latitude: 120, longitude: 35),
          GeoPoint(latitude: double.nan, longitude: 35),
        ]) {
          orders.order = ActiveOrder(
            status: ActiveOrderStatus.accepted,

            orderId: 'o',
            restaurantName: 'r',
            pickupLocation: pickup,
          );
          await cubit.load();
          // The same state as any other active order…
          final state = cubit.state as CurrentOrderActive;
          expect(state.hasActiveOrder, isTrue);
          expect(state.order.orderId, 'o');
          // …with only navigation off, and no made-up destination.
          expect(state.canNavigateToPickup, isFalse);
          expect(state.pickup, isNull);
        }
      },
    );

    test(
      'empty, not configured and failure are three different states',
      () async {
        await cubit.load();
        expect(cubit.state, isA<CurrentOrderEmpty>());

        orders.error = const OrderBackendNotConfiguredException();
        await cubit.load();
        expect(cubit.state, isA<CurrentOrderNotConfigured>());
        expect(cubit.state, isNot(isA<CurrentOrderFailure>()));

        orders.error = const OrderNetworkUnavailableException();
        await cubit.load();
        expect(
          (cubit.state as CurrentOrderFailure).kind,
          CurrentOrderFailureKind.noInternet,
        );
        orders.error = const OrderServiceUnavailableException();
        await cubit.load();
        expect(
          (cubit.state as CurrentOrderFailure).kind,
          CurrentOrderFailureKind.serviceUnavailable,
        );
        // None of them is an active order.
        expect(cubit.state.hasActiveOrder, isFalse);
      },
    );

    test('every load asks the server again and replaces the state', () async {
      orders.order = testActiveOrder;
      await cubit.load();
      expect(cubit.state, isA<CurrentOrderActive>());
      // The order ended on the server in the meantime.
      orders.order = null;
      await cubit.load();
      expect(cubit.state, isA<CurrentOrderEmpty>());
      expect(orders.calls, 2);
    });

    test('an answer arriving after close is dropped', () async {
      orders.pending = Completer<void>();
      orders.order = testActiveOrder;
      final load = cubit.load();
      await cubit.close();
      orders.pending!.complete();
      await load;
      expect(cubit.state, isA<CurrentOrderLoading>());
    });

    test('states do not print order details', () async {
      orders.order = testActiveOrder;
      await cubit.load();
      final text = cubit.state.toString();
      expect(text, isNot(contains('order-42')));
      expect(text, isNot(contains(testActiveOrder.restaurantName)));
    });
  });

  group('flow in the app', () {
    late FakeInternetConnectionService internet;
    late FakeAuthRepository auth;

    setUp(() {
      internet = FakeInternetConnectionService();
      auth = FakeAuthRepository(hasSession: true);
    });

    Future<void> launch(WidgetTester tester) async {
      await tester.pumpWidget(
        MainApp(
          connectivityService: internet,
          authRepository: auth,
          activeOrderRepository: orders,
        ),
      );
      await tester.pumpAndSettle();
      expect(find.byType(HomeScreen), findsOneWidget);
      // Startup resolved the active order once (D-A73); count from here.
      orders.calls = 0;
    }

    final mapsButton = find.widgetWithText(TextButton, l10n.openInGoogleMaps);

    /// Answers the real `url_launcher` channel and returns the links the app
    /// asked the system to open.
    List<String> mockLauncher(
      WidgetTester tester, {
      bool installed = true,
      bool fails = false,
    }) {
      const channel = MethodChannel('plugins.flutter.io/url_launcher');
      final opened = <String>[];
      tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(channel, (
        call,
      ) async {
        if (call.method == 'canLaunch') return installed;
        if (fails) throw PlatformException(code: 'launch');
        opened.add((call.arguments as Map)['url'] as String);
        return true;
      });
      addTearDown(
        () => tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
          channel,
          null,
        ),
      );
      return opened;
    }

    CurrentOrderCubit cubit(WidgetTester tester) =>
        tester.element(find.byType(MaterialApp)).read<CurrentOrderCubit>();

    /// Opens the standalone page the way acceptance/recovery do: a fresh
    /// authoritative read, then the page pushed above the current tab.
    Future<void> openCurrentOrder(WidgetTester tester) async {
      unawaited(cubit(tester).load());
      unawaited(
        GoRouter.of(
          tester.element(find.byType(AppNavBar)),
        ).push(RoutesString.currentOrder),
      );
      await tester.pumpAndSettle();
      expect(find.byType(CurrentOrderScreen), findsOneWidget);
    }

    testWidgets('startup looks the order up once', (tester) async {
      final probe = FakeActiveOrderRepository();
      orders = probe;
      await tester.pumpWidget(
        MainApp(
          connectivityService: internet,
          authRepository: auth,
          activeOrderRepository: probe,
        ),
      );
      await tester.pumpAndSettle();
      expect(probe.calls, 1);
      expect(find.byType(HomeScreen), findsOneWidget);
    });

    testWidgets('the page is read-only and above the shell (no bar)', (
      tester,
    ) async {
      await launch(tester);
      await openCurrentOrder(tester);
      expect(orders.calls, 1);
      // Read-only destination: no form, no input, no "add" control.
      expect(find.byType(TextField), findsNothing);
      expect(find.byType(Form), findsNothing);
      expect(find.byIcon(Icons.add), findsNothing);
      expect(find.text(l10n.currentOrderTitle), findsOneWidget);
      expect(find.byType(MainNavigationBar), findsNothing);
    });

    testWidgets('no active order → localized empty state, no toast', (
      tester,
    ) async {
      await launch(tester);
      await openCurrentOrder(tester);
      expect(l10n.currentOrderEmptyTitle, 'لا يوجد لديك طلب فعال حالياً');
      expect(find.text(l10n.currentOrderEmptyTitle), findsOneWidget);
      expect(find.byType(ActiveOrderPickupView), findsNothing);
      expect(find.byType(SnackBar), findsNothing);

      // Refresh asks again.
      await tester.tap(find.widgetWithText(FilledButton, l10n.refresh));
      await tester.pumpAndSettle();
      expect(orders.calls, 2);
    });

    testWidgets('duplicate refresh taps while loading start one lookup only', (
      tester,
    ) async {
      await launch(tester);
      orders.pending = Completer<void>();
      unawaited(cubit(tester).load());
      unawaited(
        GoRouter.of(
          tester.element(find.byType(AppNavBar)),
        ).push(RoutesString.currentOrder),
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));
      expect(find.text(l10n.currentOrderLoading), findsOneWidget);

      await tester.tap(find.byTooltip(l10n.refresh));
      await tester.pump();
      await tester.tap(find.byTooltip(l10n.refresh));
      await tester.pump();
      expect(orders.calls, 1);

      orders.pending!.complete();
      await tester.pumpAndSettle();
      expect(find.text(l10n.currentOrderEmptyTitle), findsOneWidget);
    });

    testWidgets('lookup failure → error with Retry; retry can succeed', (
      tester,
    ) async {
      await launch(tester);
      orders.error = const OrderServiceUnavailableException();
      await openCurrentOrder(tester);
      expect(find.text(l10n.currentOrderLoadFailedTitle), findsOneWidget);
      expect(find.text(l10n.serviceUnavailableMessage), findsOneWidget);
      // A failure is neither "empty" nor "active".
      expect(find.text(l10n.currentOrderEmptyTitle), findsNothing);

      orders
        ..error = null
        ..order = testActiveOrder;
      await tester.tap(find.widgetWithText(FilledButton, l10n.retry));
      await tester.pumpAndSettle();
      expect(orders.calls, 2);
      expect(find.byType(ActiveOrderPickupView), findsOneWidget);
    });

    testWidgets('offline lookup has its own message', (tester) async {
      await launch(tester);
      orders.error = const OrderNetworkUnavailableException();
      await openCurrentOrder(tester);
      expect(find.text(l10n.currentOrderNoInternet), findsOneWidget);
    });

    testWidgets('production default (no backend) → truthful not-configured', (
      tester,
    ) async {
      await tester.pumpWidget(
        MainApp(connectivityService: internet, authRepository: auth),
      );
      await tester.pumpAndSettle();
      await openCurrentOrder(tester);
      expect(find.text(l10n.currentOrderNotConfiguredTitle), findsOneWidget);
      expect(find.text(l10n.currentOrderNotConfiguredMessage), findsOneWidget);
      // Not shown as "no order", and not as a temporary outage.
      expect(find.text(l10n.currentOrderEmptyTitle), findsNothing);
      expect(find.text(l10n.currentOrderLoadFailedTitle), findsNothing);
      expect(find.text(l10n.serviceUnavailableMessage), findsNothing);
      expect(find.text(l10n.currentOrderNoInternet), findsNothing);
      // Nothing to retry: no Retry button in the body.
      expect(find.widgetWithText(FilledButton, l10n.retry), findsNothing);
      expect(find.byType(ActiveOrderPickupView), findsNothing);
    });

    test('the three outcomes have three different Arabic messages', () {
      final titles = {
        l10n.currentOrderEmptyTitle,
        l10n.currentOrderNotConfiguredTitle,
        l10n.currentOrderLoadFailedTitle,
      };
      expect(titles.length, 3);
      final bodies = {
        l10n.currentOrderEmptyMessage,
        l10n.currentOrderNotConfiguredMessage,
        l10n.serviceUnavailableMessage,
        l10n.currentOrderNoInternet,
        l10n.unexpectedError,
      };
      expect(bodies.length, 5);
      // The not-configured text never asks the user to try again.
      for (final retryWord in ['إعادة المحاولة', 'أعد المحاولة', 'بعد قليل']) {
        expect(l10n.currentOrderNotConfiguredTitle, isNot(contains(retryWord)));
        expect(
          l10n.currentOrderNotConfiguredMessage,
          isNot(contains(retryWord)),
        );
      }
    });

    testWidgets('error state is centered in the body, not the screen', (
      tester,
    ) async {
      // iPhone 17 logical size and insets.
      setScreenSize(tester, 402, 874);
      tester.view.padding = const FakeViewPadding(top: 62, bottom: 34);
      addTearDown(tester.view.resetPadding);
      await launch(tester);
      orders.error = const OrderServiceUnavailableException();
      await openCurrentOrder(tester);

      final header = tester.getRect(
        find.descendant(
          of: find.byType(CurrentOrderScreen),
          matching: find.byType(AppBar),
        ),
      );
      // Standalone page: the body runs to the screen bottom.
      const bodyBottom = 874.0;
      final icon = tester.getRect(
        find.byIcon(PhosphorIconsRegular.warningCircle),
      );
      final button = tester.getRect(
        find.widgetWithText(FilledButton, l10n.retry),
      );
      final bodyCenter = (header.bottom + bodyBottom) / 2;
      final groupCenter = (icon.top + button.bottom) / 2;
      expect(groupCenter, moreOrLessEquals(bodyCenter, epsilon: 0.5));
      expect(icon.top, greaterThan(header.bottom));
      expect(button.bottom, lessThan(bodyBottom - 34));
    });

    testWidgets('active order → the merchant, and no in-app map, route, '
        'travel time or captain position', (tester) async {
      await launch(tester);
      orders.order = testActiveOrder;
      await openCurrentOrder(tester);

      expect(find.byType(ActiveOrderPickupView), findsOneWidget);
      expect(find.text(l10n.pickupPointLabel), findsOneWidget);
      expect(find.text(testActiveOrder.restaurantName), findsOneWidget);
      expect(find.text(l10n.pickupInstructionsLabel), findsOneWidget);
      expect(find.text(testActiveOrder.pickupInstructions!), findsOneWidget);
      expect(mapsButton, findsOneWidget);
      expect(tester.widget<TextButton>(mapsButton).onPressed, isNotNull);
      // The map is gone: no platform view and no coordinates on screen.
      expect(find.byType(AndroidView), findsNothing);
      expect(find.byType(UiKitView), findsNothing);
      expect(find.textContaining('31.95'), findsNothing);
      // A standalone page: no tab bar (D-A73).
      expect(find.byType(MainNavigationBar), findsNothing);
    });

    for (final (platform, link) in [
      (
        TargetPlatform.android,
        'google.navigation:q=31.9539000,35.9106000&mode=d',
      ),
      (
        TargetPlatform.iOS,
        'comgooglemaps://?daddr=31.9539000,35.9106000&directionsmode=driving',
      ),
    ]) {
      testWidgets('${platform.name}: one tap opens Google Maps at the '
          'merchant, with no new request and no stage change', (tester) async {
        final opened = mockLauncher(tester);
        await launch(tester);
        orders.order = testActiveOrder;
        await openCurrentOrder(tester);
        final calls = orders.calls;
        final before = cubit(tester).state;

        debugDefaultTargetPlatformOverride = platform;
        await tester.tap(mapsButton);
        await tester.pumpAndSettle();
        debugDefaultTargetPlatformOverride = null;

        expect(opened, [link]);
        expect(orders.calls, calls);
        expect(cubit(tester).state, same(before));
        expect(find.byType(SnackBar), findsNothing);
      });
    }

    testWidgets('Google Maps not installed, then a failed launch: each has '
        'its message and the order stays usable', (tester) async {
      final opened = mockLauncher(tester, installed: false);
      await launch(tester);
      orders.order = testActiveOrder;
      await openCurrentOrder(tester);
      await tester.tap(mapsButton);
      await tester.pumpAndSettle();
      expect(find.text(l10n.googleMapsAppUnavailable), findsOneWidget);
      expect(opened, isEmpty);

      mockLauncher(tester, fails: true);
      await tester.tap(mapsButton);
      await tester.pumpAndSettle();
      expect(find.text(l10n.googleMapsLaunchFailed), findsOneWidget);

      expect(find.byType(ActiveOrderPickupView), findsOneWidget);
      expect(tester.widget<TextButton>(mapsButton).onPressed, isNotNull);
      expect(
        tester
            .widget<FilledButton>(
              find.widgetWithText(FilledButton, l10n.pickupArriveAction),
            )
            .onPressed,
        isNotNull,
      );
    });

    testWidgets('after returning: a reassigned order navigates to the new '
        'merchant only, and a lost one offers no navigation', (tester) async {
      final opened = mockLauncher(tester);
      await launch(tester);
      orders.order = testActiveOrder;
      await openCurrentOrder(tester);

      orders.order = const ActiveOrder(
        status: ActiveOrderStatus.accepted,
        orderId: 'order-43',
        restaurantName: 'مطعم آخر',
        pickupLocation: GeoPoint(latitude: 31.5, longitude: 35.5),
      );
      await cubit(tester).refreshed();
      await tester.pumpAndSettle();
      await tester.tap(mapsButton);
      await tester.pumpAndSettle();
      expect(opened, ['google.navigation:q=31.5000000,35.5000000&mode=d']);

      orders.order = null;
      await cubit(tester).refreshed();
      await tester.pumpAndSettle();
      expect(mapsButton, findsNothing);
    });

    testWidgets('completed elsewhere: a confirmed absence replaces the shown '
        'order on the next read', (tester) async {
      await launch(tester);
      orders.order = testActiveOrder;
      await openCurrentOrder(tester);
      expect(find.byType(ActiveOrderPickupView), findsOneWidget);
      orders.order = null;
      await cubit(tester).refreshed();
      await tester.pumpAndSettle();
      expect(find.text(l10n.currentOrderEmptyTitle), findsOneWidget);
      expect(find.byType(ActiveOrderPickupView), findsNothing);
    });

    testWidgets(
      'missing coordinates → active order shown, Google Maps disabled',
      (tester) async {
        await launch(tester);
        orders.order = const ActiveOrder(
          status: ActiveOrderStatus.accepted,

          orderId: 'order-7',
          restaurantName: 'مطعم بلا موقع',
          pickupInstructions: 'اتصل عند الوصول',
        );
        await openCurrentOrder(tester);

        // Still presented as the active order: the pickup view with its card.
        expect(find.byType(ActiveOrderPickupView), findsOneWidget);
        expect(find.text(l10n.pickupPointLabel), findsOneWidget);
        expect(find.text('مطعم بلا موقع'), findsOneWidget);
        expect(find.text('اتصل عند الوصول'), findsOneWidget);
        // Not confused with "no order" or a lookup failure.
        expect(find.text(l10n.currentOrderEmptyTitle), findsNothing);
        expect(find.text(l10n.currentOrderLoadFailedTitle), findsNothing);

        // Only the Google Maps button is off, and the page says why.
        expect(tester.widget<TextButton>(mapsButton).onPressed, isNull);
        expect(find.text(l10n.pickupLocationInvalidTitle), findsOneWidget);
        expect(
          find.text(l10n.pickupLocationInvalidMessage('مطعم بلا موقع')),
          findsOneWidget,
        );
        // The pickup itself is not blocked.
        expect(
          tester
              .widget<FilledButton>(
                find.widgetWithText(FilledButton, l10n.pickupArriveAction),
              )
              .onPressed,
          isNotNull,
        );

        // Once the server supplies coordinates, refresh enables the button.
        orders.order = testActiveOrder;
        await tester.tap(find.widgetWithText(TextButton, l10n.refresh));
        await tester.pumpAndSettle();
        expect(find.text(l10n.pickupLocationInvalidTitle), findsNothing);
        expect(tester.widget<TextButton>(mapsButton).onPressed, isNotNull);
      },
    );

    testWidgets('malformed coordinates are treated the same way', (
      tester,
    ) async {
      await launch(tester);
      orders.order = const ActiveOrder(
        status: ActiveOrderStatus.accepted,

        orderId: 'order-8',
        restaurantName: 'مطعم',
        pickupLocation: GeoPoint(latitude: 200, longitude: 35),
      );
      await openCurrentOrder(tester);
      expect(find.byType(ActiveOrderPickupView), findsOneWidget);
      expect(find.text(l10n.pickupLocationInvalidTitle), findsOneWidget);
      expect(tester.widget<TextButton>(mapsButton).onPressed, isNull);
    });

    testWidgets('a deep link shows the already-resolved state without a '
        'second lookup', (tester) async {
      orders.order = testActiveOrder;
      await tester.pumpWidget(
        MainApp(
          connectivityService: internet,
          authRepository: auth,
          activeOrderRepository: orders,
        ),
      );
      await tester.pumpAndSettle();
      // Startup recovery already opened it (D-A73).
      expect(find.byType(CurrentOrderScreen), findsOneWidget);
      final calls = orders.calls;
      GoRouter.of(
        tester.element(find.byType(CurrentOrderScreen)),
      ).go(RoutesString.currentOrder);
      await tester.pumpAndSettle();
      expect(orders.calls, calls);
      expect(find.text(testActiveOrder.restaurantName), findsOneWidget);
    });

    testWidgets('app-bar refresh revalidates the shown order', (tester) async {
      await launch(tester);
      orders.order = testActiveOrder;
      await openCurrentOrder(tester);
      orders.order = null;
      await tester.tap(find.byTooltip(l10n.refresh));
      await tester.pumpAndSettle();
      expect(find.text(l10n.currentOrderEmptyTitle), findsOneWidget);
    });

    testWidgets('sign-out during a lookup: late answer is ignored', (
      tester,
    ) async {
      await launch(tester);
      orders
        ..pending = Completer<void>()
        ..order = testActiveOrder;
      unawaited(cubit(tester).load());
      unawaited(
        GoRouter.of(
          tester.element(find.byType(AppNavBar)),
        ).push(RoutesString.currentOrder),
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));
      final session = tester
          .element(find.byType(CurrentOrderScreen))
          .read<AppSessionCubit>();
      await session.endSession();
      await tester.pumpAndSettle();
      expect(find.byType(LoginScreen), findsOneWidget);

      orders.pending!.complete();
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      expect(find.byType(LoginScreen), findsOneWidget);
    });

    group('layout', () {
      testWidgets('empty state is centered in the body below the header', (
        tester,
      ) async {
        setScreenSize(tester, 375, 800);
        tester.view.padding = const FakeViewPadding(top: 47, bottom: 34);
        addTearDown(tester.view.resetPadding);
        await launch(tester);
        await openCurrentOrder(tester);

        final header = tester.getRect(
          find.descendant(
            of: find.byType(CurrentOrderScreen),
            matching: find.byType(AppBar),
          ),
        );
        // A standalone page: the body ends above the bottom inset.
        const bodyBottom = 800.0 - 34;
        final title = tester.getRect(find.text(l10n.currentOrderEmptyTitle));
        final button = tester.getRect(
          find.widgetWithText(FilledButton, l10n.refresh),
        );
        // The header starts below the status-bar inset.
        expect(header.top, 0);
        expect(
          tester.getRect(find.text(l10n.currentOrderTitle).first).top,
          greaterThanOrEqualTo(47),
        );
        // The group sits fully inside the body…
        expect(title.top, greaterThan(header.bottom));
        expect(button.bottom, lessThan(bodyBottom));
        // …and around the middle of the body, not of the physical screen.
        final bodyCenter = (header.bottom + 800) / 2;
        final icon = tester.getRect(
          find.descendant(
            of: find.byType(CurrentOrderScreen),
            matching: find.byIcon(PhosphorIconsRegular.mapPin),
          ),
        );
        final groupCenter = (icon.top + button.bottom) / 2;
        expect(groupCenter, moreOrLessEquals(bodyCenter, epsilon: 1));
        expect((groupCenter - 400).abs(), greaterThan(1));
        // Shared horizontal inset.
        expect(title.left, greaterThanOrEqualTo(20));
        expect(title.right, lessThanOrEqualTo(375 - 20));
      });

      for (final size in const [
        Size(320, 568),
        Size(375, 800),
        Size(600, 900),
        Size(1024, 768),
        Size(740, 360),
      ]) {
        testWidgets('pickup view fits ${size.width}×${size.height}', (
          tester,
        ) async {
          setScreenSize(tester, size.width, size.height);
          await launch(tester);
          orders.order = testActiveOrder;
          await openCurrentOrder(tester);
          expect(tester.takeException(), isNull);
          await tester.ensureVisible(mapsButton);
          expect(mapsButton.hitTestable(), findsOneWidget);
          expect(tester.takeException(), isNull);
        });
      }
    });
  });
}
