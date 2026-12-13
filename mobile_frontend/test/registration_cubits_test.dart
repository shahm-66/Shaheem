// Unit tests for the registration form Cubit, the waiting-screen Cubit and
// the startup lookup Cubit (D-A103).

import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_frontend/domain/entities/captain_registration.dart';
import 'package:mobile_frontend/domain/errors/registration_exceptions.dart';
import 'package:mobile_frontend/domain/use_cases/captain_registration.dart';
import 'package:mobile_frontend/view/app_state/registration/pending_registration_cubit.dart';
import 'package:mobile_frontend/view/screens/authentication/sign_up/registration_screen/cubit/registration_cubit.dart';
import 'package:mobile_frontend/view/screens/authentication/sign_up/registration_status_screen/cubit/registration_status_cubit.dart';

import 'fakes.dart';

void main() {
  late FakeCaptainRegistrationRepository repo;

  setUp(() => repo = FakeCaptainRegistrationRepository());

  RegistrationCubit form() {
    final cubit = RegistrationCubit(SubmitCaptainRegistration(repo));
    addTearDown(cubit.close);
    return cubit;
  }

  void fill(
    RegistrationCubit cubit, {
    String name = '  كابتن تجريبي ',
    String phone = '٠٧٩١٢٣٤٥٦٧',
    String username = ' Captain.One ',
    String password = 'SilverLantern73_',
  }) {
    cubit
      ..fullNameChanged(name)
      ..phoneChanged(phone)
      ..usernameChanged(username)
      ..passwordChanged(password);
  }

  group('RegistrationCubit', () {
    test(
      'local checks: blanks, phone, username syntax; nothing sent',
      () async {
        final cubit = form();
        await cubit.submit();
        expect(cubit.state.fullNameError, RegistrationFieldError.required);
        expect(cubit.state.phoneError, RegistrationFieldError.required);
        expect(cubit.state.usernameError, RegistrationFieldError.required);
        expect(cubit.state.passwordErrors, [RegistrationFieldError.required]);

        fill(cubit, phone: '123', username: 'a b', name: 'x' * 101);
        await cubit.submit();
        expect(
          cubit.state.fullNameError,
          RegistrationFieldError.fullNameTooLong,
        );
        expect(cubit.state.phoneError, RegistrationFieldError.phoneInvalid);
        expect(
          cubit.state.usernameError,
          RegistrationFieldError.usernameFormat,
        );
        expect(cubit.state.passwordErrors, isEmpty);
        expect(repo.submitted, isEmpty);

        // Editing a field clears its error only.
        cubit.phoneChanged('0791234567');
        expect(cubit.state.phoneError, isNull);
        expect(
          cubit.state.usernameError,
          RegistrationFieldError.usernameFormat,
        );
      },
    );

    test('sends normalized values and the password exactly as typed', () async {
      final cubit = form();
      fill(cubit);
      await cubit.submit();
      expect(cubit.state.status, RegistrationSubmitStatus.submitted);
      expect(
        repo.submitted.single,
        const CaptainRegistrationDetails(
          fullName: 'كابتن تجريبي',
          phoneNumber: '0791234567',
          username: 'Captain.One',
          password: 'SilverLantern73_',
        ),
      );
    });

    test('every broken password rule is listed and nothing is sent', () async {
      final cubit = form();
      fill(cubit, password: 'a b');
      await cubit.submit();
      expect(cubit.state.passwordErrors, [
        RegistrationFieldError.passwordTooShort,
        RegistrationFieldError.passwordMissingUppercase,
        RegistrationFieldError.passwordMissingDigit,
        RegistrationFieldError.passwordMissingUnderscore,
        RegistrationFieldError.passwordInvalidCharacter,
      ]);
      fill(cubit, password: 'Captain.One7_');
      await cubit.submit();
      expect(
        cubit.state.passwordErrors,
        contains(RegistrationFieldError.passwordContainsUsername),
      );
      expect(repo.submitted, isEmpty);
      cubit.passwordChanged('x');
      expect(cubit.state.passwordErrors, isEmpty);
    });

    test('the password is dropped on a definitive answer and on close, '
        'and kept only for a retry', () async {
      for (final (answer, kept) in <(RegistrationException?, bool)>[
        (null, false),
        (
          const RegistrationValidationException({
            'password': ['password_too_common'],
          }),
          false,
        ),
        (const RegistrationUsernameUnavailableException(), false),
        (const RegistrationConflictException(), false),
        (const RegistrationConnectivityException(), true),
        (const RegistrationServiceUnavailableException(), true),
        (const RegistrationThrottledException(), true),
      ]) {
        final cubit = form();
        fill(cubit);
        if (answer != null) repo.submitAnswers.add(answer);
        await cubit.submit();
        expect(cubit.holdsPassword, kept, reason: '$answer');
        await cubit.close();
        expect(cubit.holdsPassword, isFalse);
      }
    });

    test('a double tap sends once', () async {
      final gate = Completer<void>();
      final slow = _GatedRepository(gate);
      final cubit = RegistrationCubit(SubmitCaptainRegistration(slow));
      addTearDown(cubit.close);
      fill(cubit);
      final first = cubit.submit();
      final second = cubit.submit();
      expect(cubit.state.isSubmitting, isTrue);
      gate.complete();
      await Future.wait([first, second]);
      expect(slow.calls, 1);
    });

    test(
      'server field codes become field errors; the other fields stay filled',
      () async {
        final cubit = form();
        fill(cubit);
        repo.submitAnswers.add(
          const RegistrationValidationException({
            'password': ['password_too_short'],
            'phoneNumber': ['phone_invalid'],
          }),
        );
        await cubit.submit();
        expect(cubit.state.status, RegistrationSubmitStatus.editing);
        expect(cubit.state.passwordErrors, [
          RegistrationFieldError.passwordTooShort,
        ]);
        expect(cubit.state.phoneError, RegistrationFieldError.phoneInvalid);
        expect(cubit.state.username, ' Captain.One ');

        repo.submitAnswers.add(
          const RegistrationUsernameUnavailableException(),
        );
        cubit.passwordChanged('BrightOrchard31_');
        await cubit.submit();
        expect(cubit.state.usernameError, RegistrationFieldError.usernameTaken);

        repo.submitAnswers.add(
          const RegistrationValidationException({
            'password': ['password_shiny_new_rule'],
          }),
        );
        cubit
          ..usernameChanged('captain.two')
          ..passwordChanged('BrightOrchard31_');
        await cubit.submit();
        expect(cubit.state.passwordErrors, [RegistrationFieldError.invalid]);
      },
    );

    test('message failures count up and keep the form editable', () async {
      final cubit = form();
      fill(cubit);
      for (final (error, failure) in [
        (const RegistrationThrottledException(), RegistrationFailure.throttled),
        (
          const RegistrationConnectivityException(),
          RegistrationFailure.connectivity,
        ),
        (
          const RegistrationServiceUnavailableException(),
          RegistrationFailure.serviceUnavailable,
        ),
        (const RegistrationConflictException(), RegistrationFailure.conflict),
        (
          const RegistrationNotConfiguredException(),
          RegistrationFailure.notConfigured,
        ),
        (
          const RegistrationUnexpectedException(),
          RegistrationFailure.unexpected,
        ),
      ]) {
        final before = cubit.state.failureCount;
        // A conflict is a definitive answer and drops the password (below).
        cubit.passwordChanged('SilverLantern73_');
        repo.submitAnswers.add(error);
        await cubit.submit();
        expect(cubit.state.failure, failure);
        expect(cubit.state.failureCount, before + 1);
        expect(cubit.state.status, RegistrationSubmitStatus.editing);
      }
      expect(cubit.state.fullName, '  كابتن تجريبي ');
    });
  });

  group('RegistrationStatusCubit', () {
    RegistrationStatusCubit status() {
      final cubit = RegistrationStatusCubit(
        CheckCaptainRegistrationStatus(repo),
        ClearCaptainRegistration(repo),
      );
      addTearDown(cubit.close);
      return cubit;
    }

    test('pending → approved across explicit refreshes', () async {
      repo.stored = true;
      repo.statusAnswers.addAll([
        FakeCaptainRegistrationRepository.statusOf(
          CaptainRegistrationState.pending,
        ),
        FakeCaptainRegistrationRepository.statusOf(
          CaptainRegistrationState.approved,
        ),
      ]);
      final cubit = status();
      await cubit.refresh();
      expect(
        (cubit.state as RegistrationStatusReady).status.state,
        CaptainRegistrationState.pending,
      );
      await cubit.refresh();
      expect(
        (cubit.state as RegistrationStatusReady).status.state,
        CaptainRegistrationState.approved,
      );
      await cubit.acknowledge();
      expect(repo.clearCalls, 1);
    });

    test('concurrent triggers share one request (resume + button)', () async {
      repo.stored = true;
      repo.statusGate = Completer<void>();
      final cubit = status();
      final a = cubit.refresh();
      final b = cubit.refresh();
      final c = cubit.refresh();
      repo.statusGate!.complete();
      await Future.wait([a, b, c]);
      expect(repo.statusCalls, 1);
    });

    test('a failed refresh keeps the last confirmed status', () async {
      repo.stored = true;
      final cubit = status();
      await cubit.refresh();
      repo.statusAnswers.add(const RegistrationConnectivityException());
      await cubit.refresh();
      final ready = cubit.state as RegistrationStatusReady;
      expect(ready.status.state, CaptainRegistrationState.pending);
      expect(ready.refreshFailure, RegistrationStatusIssue.connectivity);
      expect(ready.isRefreshing, isFalse);
    });

    test('no status yet + failure → unavailable with retry', () async {
      repo.stored = true;
      repo.statusAnswers.add(const RegistrationServiceUnavailableException());
      final cubit = status();
      await cubit.refresh();
      expect(
        cubit.state,
        const RegistrationStatusUnavailable(
          RegistrationStatusIssue.serviceUnavailable,
        ),
      );
      await cubit.refresh();
      expect(cubit.state, isA<RegistrationStatusReady>());
    });

    test(
      'missing or refused proof → untracked and the reference is cleared',
      () async {
        repo.stored = true;
        repo.statusAnswers.add(const RegistrationProofInvalidException());
        final cubit = status();
        await cubit.refresh();
        expect(cubit.state, isA<RegistrationStatusUntracked>());
        expect(repo.clearCalls, 1);
        expect(repo.stored, isFalse);
      },
    );
  });

  group('PendingRegistrationCubit', () {
    test('reports the stored request once', () async {
      repo.stored = true;
      final cubit = PendingRegistrationCubit(
        HasStoredCaptainRegistration(repo),
      );
      addTearDown(cubit.close);
      expect(cubit.state, isA<PendingRegistrationUnknown>());
      await cubit.start();
      expect(cubit.state, isA<PendingRegistrationOutstanding>());
    });

    test('a storage failure never blocks startup', () async {
      final cubit = PendingRegistrationCubit(
        HasStoredCaptainRegistration(_ThrowingRepository()),
      );
      addTearDown(cubit.close);
      await cubit.start();
      expect(cubit.state, isA<PendingRegistrationNone>());
    });
  });
}

class _GatedRepository extends FakeCaptainRegistrationRepository {
  _GatedRepository(this.gate);

  final Completer<void> gate;
  int calls = 0;

  @override
  Future<CaptainRegistrationStatus> submit(
    CaptainRegistrationDetails details,
  ) async {
    calls++;
    await gate.future;
    return FakeCaptainRegistrationRepository.defaultStatus;
  }
}

class _ThrowingRepository extends FakeCaptainRegistrationRepository {
  @override
  Future<bool> hasStoredRequest() async => throw StateError('keychain');
}
