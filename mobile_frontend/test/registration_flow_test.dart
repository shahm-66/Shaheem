// Widget tests of Captain self-registration through the real app (MainApp,
// router, redirect policy) with a scripted repository (D-A103).

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mobile_frontend/domain/entities/captain_registration.dart';
import 'package:mobile_frontend/domain/errors/registration_exceptions.dart';
import 'package:mobile_frontend/helper/translation/generated/app_localizations_en.dart';
import 'package:mobile_frontend/main.dart';
import 'package:mobile_frontend/util/routes/routes_string.dart';
import 'package:mobile_frontend/view/navigation/app_nav_bar.dart';
import 'package:mobile_frontend/view/screens/authentication/sign_in/view/login_screen.dart';
import 'package:mobile_frontend/view/screens/authentication/sign_up/registration_screen/view/registration_screen.dart';
import 'package:mobile_frontend/view/screens/authentication/sign_up/registration_status_screen/view/registration_status_screen.dart';
import 'package:mobile_frontend/view/screens/authentication/sign_up/registration_screen/widget/registration_form.dart';

import 'fakes.dart';
import 'test_app.dart';

/// Synthetic password that meets the D-P53 rules.
const password = 'SilverLantern73_';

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
    await tester.enterText(field(l10n.passwordLabel), password);
    final submit = find.widgetWithText(FilledButton, l10n.registrationSubmit);
    await tester.ensureVisible(submit);
    await tester.tap(submit);
    await tester.pumpAndSettle();
  }

  /// Current text of the (only) visible password field.
  String passwordText(WidgetTester tester) => tester
      .widget<EditableText>(
        find.descendant(
          of: field(l10n.passwordLabel),
          matching: find.byType(EditableText),
        ),
      )
      .controller
      .text;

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
    // The refusal was definitive, so the password must be typed again.
    expect(passwordText(tester), isEmpty);
    await tester.enterText(field(l10n.usernameLabel), 'captain.two');
    await tester.enterText(field(l10n.passwordLabel), password);
    final submit = find.widgetWithText(FilledButton, l10n.registrationSubmit);
    await tester.ensureVisible(submit);
    await tester.tap(submit);
    await tester.pumpAndSettle();
    expect(find.text(l10n.registrationServiceUnavailable), findsOneWidget);
    expect(find.byType(RegistrationScreen), findsOneWidget);
    // Nothing was decided: the retry must repeat the same request.
    expect(passwordText(tester), password);
  });

  testWidgets('password guidance, every broken rule and no symbol button', (
    tester,
  ) async {
    await openRegistration(tester);
    // The exact underscore (U+005F), not the former tatweel, in both languages.
    for (final texts in [l10n, AppLocalizationsEn()]) {
      for (final text in [
        texts.registrationPasswordHint,
        texts.registrationPasswordMissingUnderscore,
      ]) {
        expect(text, contains('_'));
        expect(text, isNot(contains('\u0640')));
      }
    }
    expect(find.text(l10n.registrationPasswordHint), findsOneWidget);

    await tester.enterText(field(l10n.fullNameLabel), 'كابتن تجريبي');
    await tester.enterText(field(l10n.phoneLabel), '0791234567');
    await tester.enterText(field(l10n.usernameLabel), 'captain.one');
    await tester.enterText(field(l10n.passwordLabel), 'Kitexy-');
    final submit = find.widgetWithText(FilledButton, l10n.registrationSubmit);
    await tester.ensureVisible(submit);
    await tester.tap(submit);
    await tester.pumpAndSettle();
    expect(registration.submitted, isEmpty);
    for (final message in [
      l10n.registrationPasswordTooShort,
      l10n.registrationPasswordMissingDigit,
      l10n.registrationPasswordMissingUnderscore,
      l10n.registrationPasswordInvalidCharacter,
    ]) {
      expect(find.textContaining(message), findsOneWidget);
    }
    // The rules stay visible beside the errors, which never repeat the value.
    expect(find.text(l10n.registrationPasswordHint), findsOneWidget);
    expect(
      find.byWidgetPredicate(
        (w) => w is Text && (w.data ?? '').contains('Kitexy'),
      ),
      findsNothing,
    );

    // Nothing inserts «_» for the applicant (D-A122): the form has no text
    // button, and the typed or pasted value is taken as it is.
    expect(
      find.descendant(
        of: find.byType(RegistrationForm),
        matching: find.byType(TextButton),
      ),
      findsNothing,
    );
    await tester.enterText(field(l10n.passwordLabel), password);
    expect(passwordText(tester), password);
    await tester.ensureVisible(submit);
    await tester.tap(submit);
    await tester.pumpAndSettle();
    expect(registration.submitted.single.password, password);
  });

  testWidgets('the password never follows the applicant to another screen', (
    tester,
  ) async {
    await launch(tester);
    // Typed at sign-in, then left for registration and back.
    await tester.enterText(field(l10n.passwordLabel), password);
    final open = find.widgetWithText(TextButton, l10n.noAccountAction);
    await tester.ensureVisible(open);
    await tester.tap(open);
    await tester.pumpAndSettle();
    expect(passwordText(tester), isEmpty);

    // Typed at registration, then left and opened again.
    await tester.enterText(field(l10n.passwordLabel), password);
    await tester.tap(find.byType(BackButton));
    await tester.pumpAndSettle();
    expect(find.byType(LoginScreen), findsOneWidget);
    expect(passwordText(tester), isEmpty);
    await tester.ensureVisible(open);
    await tester.tap(open);
    await tester.pumpAndSettle();
    expect(passwordText(tester), isEmpty);

    // The waiting screen gets no password: not in the URL, not in `extra`.
    await fillAndSubmit(tester);
    expect(find.byType(RegistrationStatusScreen), findsOneWidget);
    final route = GoRouter.of(
      tester.element(find.byType(RegistrationStatusScreen)),
    ).state;
    expect(route.uri.toString(), RoutesString.registrationStatus);
    expect(route.extra, isNull);
    expect(route.pathParameters, isEmpty);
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
