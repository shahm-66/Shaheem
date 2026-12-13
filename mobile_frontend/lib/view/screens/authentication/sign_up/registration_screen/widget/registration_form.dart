// The Captain registration form: name, phone, username, password, submit.

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:mobile_frontend/helper/translation/generated/app_localizations.dart';
import 'package:mobile_frontend/helper/translation/l10n_extension.dart';
import 'package:mobile_frontend/theme/app_color.dart';
import 'package:mobile_frontend/view/screens/authentication/sign_up/registration_screen/cubit/registration_cubit.dart';
import 'package:mobile_frontend/view/widget/buttons/app_button.dart';
import 'package:mobile_frontend/view/widget/text_field/app_text_form_field.dart';

/// The four agreed fields (D-A103) and «إنشاء حساب جديد», rendered from
/// [RegistrationCubit] state.
///
/// Owns only UI resources (controllers, focus nodes). Values, validation
/// and submission go through the Cubit. "Next" walks the fields in order;
/// "Done" on the password submits. Fields stay filled (read-only while
/// sending) and editable again after a failure, except the password: its
/// field empties once the Cubit drops the value (a definitive answer) and
/// when the form goes away. Phone and username type left-to-right inside the
/// RTL layout. The password keeps the shared visibility toggle, its rules
/// stay visible under it, and «_» has its own insert action.
class RegistrationForm extends StatefulWidget {
  const RegistrationForm({super.key});

  @override
  State<RegistrationForm> createState() => _RegistrationFormState();
}

class _RegistrationFormState extends State<RegistrationForm> {
  final _fullName = TextEditingController();
  final _phone = TextEditingController();
  final _username = TextEditingController();
  final _password = TextEditingController();
  final _phoneFocus = FocusNode();
  final _usernameFocus = FocusNode();
  final _passwordFocus = FocusNode();

  @override
  void dispose() {
    _password.clear();
    for (final c in [_fullName, _phone, _username, _password]) {
      c.dispose();
    }
    for (final f in [_phoneFocus, _usernameFocus, _passwordFocus]) {
      f.dispose();
    }
    super.dispose();
  }

  void _submit(BuildContext context) {
    FocusScope.of(context).unfocus();
    context.read<RegistrationCubit>().submit();
  }

  /// Empties the field once the Cubit no longer holds the password. An
  /// accepted registration first ends the autofill session, so the platform
  /// password manager can still offer to save what the applicant typed.
  void _onSubmissionEnded(BuildContext context, RegistrationState state) {
    if (context.read<RegistrationCubit>().holdsPassword) return;
    if (state.status == RegistrationSubmitStatus.submitted) {
      TextInput.finishAutofillContext();
    }
    _password.clear();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;

    return BlocConsumer<RegistrationCubit, RegistrationState>(
      listenWhen: (previous, current) =>
          previous.isSubmitting && !current.isSubmitting,
      listener: _onSubmissionEnded,
      builder: (context, state) {
        final cubit = context.read<RegistrationCubit>();
        final busy = state.status != RegistrationSubmitStatus.editing;
        String? message(RegistrationFieldError? error) =>
            error == null ? null : registrationFieldMessage(l10n, error);

        return AutofillGroup(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              AppTextFormField(
                controller: _fullName,
                label: l10n.fullNameLabel,
                errorText: message(state.fullNameError),
                keyboardType: TextInputType.name,
                textInputAction: TextInputAction.next,
                autofillHints: const [AutofillHints.name],
                readOnly: busy,
                startIcon: const Icon(Icons.badge_outlined),
                onChanged: cubit.fullNameChanged,
                onFieldSubmitted: (_) => _phoneFocus.requestFocus(),
              ),
              const SizedBox(height: 16),
              AppTextFormField(
                controller: _phone,
                focusNode: _phoneFocus,
                label: l10n.phoneLabel,
                errorText: message(state.phoneError),
                keyboardType: TextInputType.phone,
                textInputAction: TextInputAction.next,
                autofillHints: const [AutofillHints.telephoneNumberNational],
                textDirection: TextDirection.ltr,
                inputFormatters: [LengthLimitingTextInputFormatter(20)],
                readOnly: busy,
                startIcon: const Icon(Icons.phone_outlined),
                onChanged: cubit.phoneChanged,
                onFieldSubmitted: (_) => _usernameFocus.requestFocus(),
              ),
              const SizedBox(height: 16),
              AppTextFormField(
                controller: _username,
                focusNode: _usernameFocus,
                label: l10n.usernameLabel,
                errorText: message(state.usernameError),
                keyboardType: TextInputType.text,
                textInputAction: TextInputAction.next,
                autofillHints: const [AutofillHints.newUsername],
                // Usernames are Latin letters, digits, `_` and `.` (D-A65).
                textDirection: TextDirection.ltr,
                autocorrect: false,
                enableSuggestions: false,
                readOnly: busy,
                startIcon: const Icon(Icons.person_outline),
                onChanged: cubit.usernameChanged,
                onFieldSubmitted: (_) => _passwordFocus.requestFocus(),
              ),
              const SizedBox(height: 16),
              AppTextFormField(
                controller: _password,
                focusNode: _passwordFocus,
                label: l10n.passwordLabel,
                errorText: state.passwordErrors.isEmpty
                    ? null
                    : state.passwordErrors.map(message).join('\n'),
                // Several rules can fail at once; each has its own line.
                style: const AppTextFieldStyle(errorMaxLines: 12),
                obscureText: true,
                keyboardType: TextInputType.visiblePassword,
                textInputAction: TextInputAction.done,
                autofillHints: const [AutofillHints.newPassword],
                readOnly: busy,
                startIcon: const Icon(Icons.lock_outline),
                onChanged: cubit.passwordChanged,
                onFieldSubmitted: (_) => _submit(context),
              ),
              const SizedBox(height: 8),
              // Not the field's helper text: that disappears while an error
              // shows, exactly when the rules are needed.
              Text(
                l10n.registrationPasswordHint,
                style: Theme.of(
                  context,
                ).textTheme.bodySmall?.copyWith(color: AppColor.textSecondary),
              ),
              const SizedBox(height: 24),
              AppButton(
                label: l10n.registrationSubmit,
                expand: true,
                isLoading: busy,
                onPressed: () => _submit(context),
              ),
            ],
          ),
        );
      },
    );
  }
}

/// Localized text for a registration field error.
String registrationFieldMessage(
  AppLocalizations l10n,
  RegistrationFieldError error,
) => switch (error) {
  RegistrationFieldError.required => l10n.fieldRequired,
  RegistrationFieldError.fullNameTooLong => l10n.registrationFullNameTooLong,
  RegistrationFieldError.phoneInvalid => l10n.invalidPhone,
  RegistrationFieldError.usernameLength => l10n.usernameLengthInvalid,
  RegistrationFieldError.usernameFormat => l10n.usernameFormatInvalid,
  RegistrationFieldError.usernameTaken => l10n.registrationUsernameTaken,
  RegistrationFieldError.passwordTooShort => l10n.registrationPasswordTooShort,
  RegistrationFieldError.passwordTooLong => l10n.registrationPasswordTooLong,
  RegistrationFieldError.passwordMissingUppercase =>
    l10n.registrationPasswordMissingUppercase,
  RegistrationFieldError.passwordMissingLowercase =>
    l10n.registrationPasswordMissingLowercase,
  RegistrationFieldError.passwordMissingDigit =>
    l10n.registrationPasswordMissingDigit,
  RegistrationFieldError.passwordMissingUnderscore =>
    l10n.registrationPasswordMissingUnderscore,
  RegistrationFieldError.passwordInvalidCharacter =>
    l10n.registrationPasswordInvalidCharacter,
  RegistrationFieldError.passwordTooCommon =>
    l10n.registrationPasswordTooCommon,
  RegistrationFieldError.passwordContainsUsername =>
    l10n.registrationPasswordContainsUsername,
  RegistrationFieldError.invalid => l10n.registrationFieldInvalid,
};

/// Localized text for a message-level registration failure.
String registrationFailureMessage(
  AppLocalizations l10n,
  RegistrationFailure failure,
) => switch (failure) {
  RegistrationFailure.throttled => l10n.registrationThrottled,
  RegistrationFailure.connectivity => l10n.registrationConnectivity,
  RegistrationFailure.serviceUnavailable => l10n.registrationServiceUnavailable,
  RegistrationFailure.conflict => l10n.registrationConflict,
  RegistrationFailure.notConfigured => l10n.registrationNotConfigured,
  RegistrationFailure.unexpected => l10n.registrationUnexpected,
};
