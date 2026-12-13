// State management for the Captain registration form (D-A103).

import 'package:flutter/foundation.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:mobile_frontend/domain/entities/captain_registration.dart';
import 'package:mobile_frontend/domain/errors/registration_exceptions.dart';
import 'package:mobile_frontend/domain/use_cases/captain_registration.dart';
import 'package:mobile_frontend/util/validators/password_policy.dart';
import 'package:mobile_frontend/util/validators/validation_error.dart';
import 'package:mobile_frontend/util/validators/validators.dart';

part 'registration_state.dart';

/// Drives «إنشاء حساب جديد»: field values, the local convenience checks,
/// one submission at a time and the mapping of server answers to field
/// errors or messages.
///
/// Feature-scoped (created by the `/register` route). The server is the
/// authority on every creation rule; locally blanks, the phone format, the
/// username syntax, the name length and the password rules of
/// [PasswordPolicy] are checked first. The password is sent exactly as typed.
///
/// The password is held only here and only while it is needed: it is dropped
/// on every definitive answer (accepted or refused) and when the Cubit
/// closes. It is kept after a failure with an unknown or retryable outcome,
/// because the retry must repeat the same request. The other fields always
/// keep their values. It never navigates: the screen opens the waiting page
/// when [RegistrationState.status] becomes
/// [RegistrationSubmitStatus.submitted].
class RegistrationCubit extends Cubit<RegistrationState> {
  RegistrationCubit(this._submit) : super(const RegistrationState());

  /// Same bound as the server (`full_name_too_long`).
  static const int fullNameMaxLength = 100;

  final SubmitCaptainRegistration _submit;

  /// Kept out of [RegistrationState] on purpose.
  String _password = '';

  /// Whether the password is still held. The form clears its field when an
  /// operation ends and this is false.
  bool get holdsPassword => _password.isNotEmpty;

  @override
  Future<void> close() {
    _password = '';
    return super.close();
  }

  void fullNameChanged(String value) =>
      emit(state.copyWith(fullName: value, fullNameError: () => null));

  void phoneChanged(String value) =>
      emit(state.copyWith(phoneNumber: value, phoneError: () => null));

  void usernameChanged(String value) =>
      emit(state.copyWith(username: value, usernameError: () => null));

  void passwordChanged(String value) {
    _password = value;
    if (state.passwordErrors.isNotEmpty) {
      emit(state.copyWith(passwordErrors: const []));
    }
  }

  /// Validates and submits. Ignored while sending or after success, so a
  /// double tap cannot start a second request.
  Future<void> submit() async {
    if (state.status != RegistrationSubmitStatus.editing) return;

    final fullName = state.fullName.trim();
    final fullNameError = fullName.isEmpty
        ? RegistrationFieldError.required
        : fullName.length > fullNameMaxLength
        ? RegistrationFieldError.fullNameTooLong
        : null;
    final phoneError = switch (Validators.phone(state.phoneNumber)) {
      null => null,
      ValidationError.required => RegistrationFieldError.required,
      _ => RegistrationFieldError.phoneInvalid,
    };
    final usernameError = switch (Validators.loginUsername(state.username)) {
      null => null,
      ValidationError.usernameRequired => RegistrationFieldError.required,
      ValidationError.usernameFormat => RegistrationFieldError.usernameFormat,
      _ => RegistrationFieldError.usernameLength,
    };
    final passwordErrors = [
      for (final code in PasswordPolicy.brokenRules(
        _password,
        username: Validators.normalizeLoginUsername(state.username),
      ))
        _fromCode(code),
    ];
    if (fullNameError != null ||
        phoneError != null ||
        usernameError != null ||
        passwordErrors.isNotEmpty) {
      emit(
        state.copyWith(
          fullNameError: () => fullNameError,
          phoneError: () => phoneError,
          usernameError: () => usernameError,
          passwordErrors: passwordErrors,
        ),
      );
      return;
    }

    emit(
      state.copyWith(
        status: RegistrationSubmitStatus.submitting,
        failure: () => null,
      ),
    );
    try {
      await _submit(
        CaptainRegistrationDetails(
          fullName: fullName,
          phoneNumber: Validators.normalizePhone(state.phoneNumber),
          username: Validators.normalizeLoginUsername(state.username),
          password: _password,
        ),
      );
      if (isClosed) return;
      _password = '';
      emit(state.copyWith(status: RegistrationSubmitStatus.submitted));
    } on RegistrationValidationException catch (e) {
      if (isClosed) return;
      _password = '';
      _applyFieldErrors(e.fieldErrors);
    } on RegistrationUsernameUnavailableException {
      if (isClosed) return;
      _password = '';
      emit(
        state.copyWith(
          status: RegistrationSubmitStatus.editing,
          usernameError: () => RegistrationFieldError.usernameTaken,
        ),
      );
    } on RegistrationException catch (e) {
      if (isClosed) return;
      if (e is RegistrationConflictException) _password = '';
      _fail(switch (e) {
        RegistrationThrottledException() => RegistrationFailure.throttled,
        RegistrationConnectivityException() => RegistrationFailure.connectivity,
        RegistrationServiceUnavailableException() =>
          RegistrationFailure.serviceUnavailable,
        RegistrationConflictException() => RegistrationFailure.conflict,
        RegistrationNotConfiguredException() =>
          RegistrationFailure.notConfigured,
        _ => RegistrationFailure.unexpected,
      });
    } on Object {
      if (isClosed) return;
      _fail(RegistrationFailure.unexpected);
    }
  }

  void _fail(RegistrationFailure failure) => emit(
    state.copyWith(
      status: RegistrationSubmitStatus.editing,
      failure: () => failure,
      failureCount: state.failureCount + 1,
    ),
  );

  void _applyFieldErrors(Map<String, List<String>> errors) {
    RegistrationFieldError? first(String field) {
      final codes = errors[field];
      return codes == null || codes.isEmpty ? null : _fromCode(codes.first);
    }

    final fullName = first('fullName');
    final phone = first('phoneNumber');
    final username = first('username');
    final password = [
      for (final code in errors['password'] ?? const <String>[])
        _fromCode(code),
    ];
    if (fullName == null &&
        phone == null &&
        username == null &&
        password.isEmpty) {
      _fail(RegistrationFailure.unexpected);
      return;
    }
    emit(
      state.copyWith(
        status: RegistrationSubmitStatus.editing,
        fullNameError: () => fullName,
        phoneError: () => phone,
        usernameError: () => username,
        passwordErrors: password,
      ),
    );
  }

  static RegistrationFieldError _fromCode(String code) => switch (code) {
    'full_name_required' ||
    'username_required' ||
    'password_required' => RegistrationFieldError.required,
    'full_name_too_long' => RegistrationFieldError.fullNameTooLong,
    'phone_invalid' => RegistrationFieldError.phoneInvalid,
    'username_length' => RegistrationFieldError.usernameLength,
    'username_characters' => RegistrationFieldError.usernameFormat,
    'username_unavailable' => RegistrationFieldError.usernameTaken,
    'password_too_short' => RegistrationFieldError.passwordTooShort,
    'password_too_long' => RegistrationFieldError.passwordTooLong,
    'password_missing_uppercase' =>
      RegistrationFieldError.passwordMissingUppercase,
    'password_missing_lowercase' =>
      RegistrationFieldError.passwordMissingLowercase,
    'password_missing_digit' => RegistrationFieldError.passwordMissingDigit,
    'password_missing_underscore' =>
      RegistrationFieldError.passwordMissingUnderscore,
    'password_invalid_character' =>
      RegistrationFieldError.passwordInvalidCharacter,
    'password_too_common' => RegistrationFieldError.passwordTooCommon,
    'password_contains_username' =>
      RegistrationFieldError.passwordContainsUsername,
    _ => RegistrationFieldError.invalid,
  };
}
