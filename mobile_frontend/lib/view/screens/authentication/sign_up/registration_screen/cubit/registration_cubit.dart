// State management for the Captain registration form (D-A103).

import 'package:flutter/foundation.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:mobile_frontend/domain/entities/captain_registration.dart';
import 'package:mobile_frontend/domain/errors/registration_exceptions.dart';
import 'package:mobile_frontend/domain/use_cases/captain_registration.dart';
import 'package:mobile_frontend/util/validators/validation_error.dart';
import 'package:mobile_frontend/util/validators/validators.dart';

part 'registration_state.dart';

/// Drives «إنشاء حساب جديد»: field values, the local convenience checks,
/// one submission at a time and the mapping of server answers to field
/// errors or messages.
///
/// Feature-scoped (created by the `/register` route). The server is the
/// authority on every creation rule: locally only blanks, the phone format,
/// the username syntax and the name length are checked; the password only
/// has to be non-empty and is sent exactly as typed. On a recoverable
/// failure every field keeps its value. It never navigates: the screen
/// opens the waiting page when [RegistrationState.status] becomes
/// [RegistrationSubmitStatus.submitted].
class RegistrationCubit extends Cubit<RegistrationState> {
  RegistrationCubit(this._submit) : super(const RegistrationState());

  /// Same bound as the server (`full_name_too_long`).
  static const int fullNameMaxLength = 100;

  final SubmitCaptainRegistration _submit;

  /// Kept out of [RegistrationState] on purpose.
  String _password = '';

  void fullNameChanged(String value) =>
      emit(state.copyWith(fullName: value, fullNameError: () => null));

  void phoneChanged(String value) =>
      emit(state.copyWith(phoneNumber: value, phoneError: () => null));

  void usernameChanged(String value) =>
      emit(state.copyWith(username: value, usernameError: () => null));

  void passwordChanged(String value) {
    _password = value;
    if (state.passwordError != null) {
      emit(state.copyWith(passwordError: () => null));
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
    final passwordError = _password.isEmpty
        ? RegistrationFieldError.required
        : null;
    if (fullNameError != null ||
        phoneError != null ||
        usernameError != null ||
        passwordError != null) {
      emit(
        state.copyWith(
          fullNameError: () => fullNameError,
          phoneError: () => phoneError,
          usernameError: () => usernameError,
          passwordError: () => passwordError,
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
      emit(state.copyWith(status: RegistrationSubmitStatus.submitted));
    } on RegistrationValidationException catch (e) {
      if (isClosed) return;
      _applyFieldErrors(e.fieldErrors);
    } on RegistrationUsernameUnavailableException {
      if (isClosed) return;
      emit(
        state.copyWith(
          status: RegistrationSubmitStatus.editing,
          usernameError: () => RegistrationFieldError.usernameTaken,
        ),
      );
    } on RegistrationException catch (e) {
      if (isClosed) return;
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
    final password = first('password');
    if (fullName == null &&
        phone == null &&
        username == null &&
        password == null) {
      _fail(RegistrationFailure.unexpected);
      return;
    }
    emit(
      state.copyWith(
        status: RegistrationSubmitStatus.editing,
        fullNameError: () => fullName,
        phoneError: () => phone,
        usernameError: () => username,
        passwordError: () => password,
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
    'password_too_common' => RegistrationFieldError.passwordTooCommon,
    'password_contains_username' =>
      RegistrationFieldError.passwordContainsUsername,
    _ => RegistrationFieldError.invalid,
  };
}
