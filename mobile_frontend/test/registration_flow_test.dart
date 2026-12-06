// Widget tests of Captain self-registration through the real app (MainApp,
// router, redirect policy) with a scripted repository (D-A103).

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mobile_frontend/domain/entities/captain_registration.dart';
import 'package:mobile_frontend/domain/errors/registration_exceptions.dart';
import 'package:mobile_frontend/main.dart';
import 'package:mobile_frontend/util/routes/routes_string.dart';
import 'package:mobile_frontend/view/navigation/app_nav_bar.dart';
import 'package:mobile_frontend/view/screens/authentication/sign_in/view/login_screen.dart';
import 'package:mobile_frontend/view/screens/authentication/sign_up/registration_screen/view/registration_screen.dart';
import 'package:mobile_frontend/view/screens/authentication/sign_up/registration_status_screen/view/registration_status_screen.dart';

import 'fakes.dart';
import 'test_app.dart';

void main() {
  late FakeInternetConnectionService internet;
  late FakeAuthRepository auth;
  late FakeCaptainRegistrationRepository registration;

  setUp(() {
    internet = FakeInternetConnectionService();
    auth = FakeAuthRepository();
    registration = FakeCaptainRegistrationRepository();
  });

  Future<void> launch(WidgetTester tester) async {
    await tester.pumpWidget(
      MainApp(
        connectivityService: internet,
        authRepository: auth,
        captainRegistrationRepository: registration,
      ),
    );
    await tester.pumpAndSettle();
  }

  Finder field(String label) => find.widgetWithText(TextFormField, label);

  Future<void> openRegistration(WidgetTester tester) async {
    await launch(tester);
    expect(find.byType(LoginScreen), findsOneWidget);
    final action = find.widgetWithText(TextButton, l10n.noAccountAction);
    await tester.ensureVisible(action);
    await tester.tap(action);
    await tester.pumpAndSettle();
    expect(find.byType(RegistrationScreen), findsOneWidget);
  }

  Future<void> fillAndSubmit(WidgetTester tester) async {
    await tester.enterText(field(l10n.fullNameLabel), 'كابتن تجريبي');
    await tester.enterText(field(l10n.phoneLabel), '0791234567');
    await tester.enterText(field(l10n.usernameLabel), 'captain.one');
    await tester.enterText(field(l10n.passwordLabel), 'long pass phrase 2026');
    final submit = find.widgetWithText(FilledButton, l10n.registrationSubmit);
    await tester.ensureVisible(submit);
    await tester.tap(submit);
    await tester.pumpAndSettle();
  }

  void goTo(WidgetTester tester, String location) =>
      GoRouter.of(tester.element(find.byType(Scaffold).first)).go(location);

  testWidgets(
    'register once → waiting screen shows pending; Home stays closed',
    (tester) async {
      await openRegistration(tester);
      expect(find.text(l10n.registrationTitle), findsOneWidget);
      // Exactly the four agreed fields.
      expect(find.byType(TextFormField), findsNWidgets(4));

      await fillAndSubmit(tester);
      expect(registration.submitted, hasLength(1));
      expect(registration.submitted.single.username, 'captain.one');
      expect(find.byType(RegistrationStatusScreen), findsOneWidget);
      expect(find.text(l10n.registrationPendingTitle), findsOneWidget);
      expect(find.byType(BackButton), findsNothing);

      // A deep link to Home (or any protected route) without a session → Login.
      goTo(tester, RoutesString.home);
      await tester.pumpAndSettle();
      expect(find.byType(AppNavBar), findsNothing);
      expect(find.byType(LoginScreen), findsOneWidget);
    },
  );

  testWidgets('field errors from the server show inline and keep the values', (
    tester,
  ) async {
    registration.submitAnswers.add(
      const RegistrationUsernameUnavailableException(),
    );
    await openRegistration(tester);
    await fillAndSubmit(tester);
    expect(find.byType(RegistrationScreen), findsOneWidget);
    expect(find.text(l10n.registrationUsernameTaken), findsOneWidget);
    expect(find.text('كابتن تجريبي'), findsOneWidget);

    // A transient failure: toast, still on the form, nothing navigates.
    registration.submitAnswers.add(
      const RegistrationServiceUnavailableException(),
    );
    await tester.enterText(field(l10n.usernameLabel), 'captain.two');
    final submit = find.widgetWithText(FilledButton, l10n.registrationSubmit);
    await tester.ensureVisible(submit);
    await tester.tap(submit);
    await tester.pumpAndSettle();
    expect(find.text(l10n.registrationServiceUnavailable), findsOneWidget);
    expect(find.byType(RegistrationScreen), findsOneWidget);
  });

  testWidgets('restart with a stored request resumes the waiting screen', (
    tester,
  ) async {
    registration.stored = true;
    await launch(tester);
    expect(find.byType(RegistrationStatusScreen), findsOneWidget);
    expect(find.text(l10n.registrationPendingTitle), findsOneWidget);
    expect(registration.statusCalls, 1);

    // Foreground return re-checks once. The framework requires the real
    // lifecycle order (resumed → inactive → hidden → paused and back).
    for (final state in const [
      AppLifecycleState.inactive,
      AppLifecycleState.hidden,
      AppLifecycleState.paused,
      AppLifecycleState.hidden,
      AppLifecycleState.inactive,
      AppLifecycleState.resumed,
    ]) {
      tester.binding.handleAppLifecycleStateChanged(state);
    }
    await tester.pumpAndSettle();
    expect(registration.statusCalls, 2);

    // The applicant may still go to Login; the request stays stored.
    await tester.tap(
      find.widgetWithText(TextButton, l10n.registrationBackToLogin),
    );
    await tester.pumpAndSettle();
    expect(find.byType(LoginScreen), findsOneWidget);
    expect(registration.stored, isTrue);
  });

  testWidgets('pending → approved: sign-in opens the normal Login', (
    tester,
  ) async {
    registration.stored = true;
    registration.statusAnswers.addAll([
      FakeCaptainRegistrationRepository.statusOf(
        CaptainRegistrationState.pending,
      ),
      FakeCaptainRegistrationRepository.statusOf(
        CaptainRegistrationState.approved,
      ),
    ]);
    await launch(tester);
    await tester.tap(
      find.widgetWithText(FilledButton, l10n.registrationRefresh),
    );
    await tester.pumpAndSettle();
    expect(find.text(l10n.registrationApprovedTitle), findsOneWidget);

    await tester.tap(
      find.widgetWithText(FilledButton, l10n.registrationApprovedAction),
    );
    await tester.pumpAndSettle();
    expect(find.byType(LoginScreen), findsOneWidget);
    expect(registration.clearCalls, 1);
    // No session was created by the registration flow.
    expect(auth.hasSession, isFalse);
  });

  testWidgets('rejected and untracked return to Login and forget the request', (
    tester,
  ) async {
    registration.stored = true;
    registration.statusAnswers.add(
      FakeCaptainRegistrationRepository.statusOf(
        CaptainRegistrationState.rejected,
      ),
    );
    await launch(tester);
    expect(find.text(l10n.registrationRejectedTitle), findsOneWidget);
    await tester.tap(
      find.widgetWithText(FilledButton, l10n.registrationBackToLogin),
    );
    await tester.pumpAndSettle();
    expect(find.byType(LoginScreen), findsOneWidget);
    expect(registration.stored, isFalse);
  });

  testWidgets('a refused proof shows the untracked explanation', (
    tester,
  ) async {
    registration.stored = true;
    registration.statusAnswers.add(const RegistrationProofInvalidException());
    await launch(tester);
    expect(find.text(l10n.registrationUntrackedTitle), findsOneWidget);
    expect(registration.stored, isFalse);
  });

  testWidgets('no status yet and a failure → retry state', (tester) async {
    registration.stored = true;
    registration.statusAnswers.add(const RegistrationConnectivityException());
    await launch(tester);
    expect(find.text(l10n.registrationStatusUnavailableTitle), findsOneWidget);
    await tester.tap(find.widgetWithText(FilledButton, l10n.retry));
    await tester.pumpAndSettle();
    expect(find.text(l10n.registrationPendingTitle), findsOneWidget);
  });

  testWidgets(
    'narrow phone at large text: registration form does not overflow',
    (tester) async {
      setScreenSize(tester, 320, 568);
      tester.platformDispatcher.textScaleFactorTestValue = 2.0;
      addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
      await openRegistration(tester);
      expect(tester.takeException(), isNull);
      final submit = find.widgetWithText(FilledButton, l10n.registrationSubmit);
      await tester.ensureVisible(submit);
      expect(submit, findsOneWidget);
    },
  );
}
