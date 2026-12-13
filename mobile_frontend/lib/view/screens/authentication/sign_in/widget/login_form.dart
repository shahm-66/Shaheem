// The Login form: username, password, forgot-password and the submit button.

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:mobile_frontend/helper/translation/l10n_extension.dart';
import 'package:mobile_frontend/util/validators/validation_error.dart';
import 'package:mobile_frontend/util/validators/validation_messages.dart';
import 'package:mobile_frontend/view/screens/authentication/sign_in/cubit/login_cubit.dart';
import 'package:mobile_frontend/view/screens/authentication/sign_in/widget/forgot_password_popup.dart';
import 'package:mobile_frontend/view/widget/buttons/app_button.dart';
import 'package:mobile_frontend/view/widget/buttons/app_text_button.dart';
import 'package:mobile_frontend/view/widget/text_field/app_text_form_field.dart';

/// Username and password fields plus the Login button, rendered from
/// [LoginCubit] state. The Forgot Password action sits directly under the
/// password field it belongs to, on the reading-start side.
///
/// Owns only UI resources (text controllers and focus nodes). All values,
/// validation and submission go through the Cubit:
/// - Username "Next" moves focus to the password; password "Done" submits.
/// - Fields stay filled and read-only while a submission runs. The password
///   field empties once the Cubit drops the value and when the form goes away.
/// - No password rule or character filter applies at sign-in (D-P53). An
///   older password may hold «ـ», so it keeps an insert action here.
/// - Field errors come from the Cubit and clear as soon as the field is
///   edited.
/// - Both fields use the shared `AppTextFieldStyle` defaults (no per-call
///   style), so their borders match in every state.
class LoginForm extends StatefulWidget {
  const LoginForm({super.key});

  @override
  State<LoginForm> createState() => _LoginFormState();
}

class _LoginFormState extends State<LoginForm> {
  final _usernameController = TextEditingController();
  final _passwordController = TextEditingController();
  final _passwordFocus = FocusNode();

  @override
  void dispose() {
    _passwordController.clear();
    _usernameController.dispose();
    _passwordController.dispose();
    _passwordFocus.dispose();
    super.dispose();
  }

  /// Hides the keyboard, then asks the Cubit to submit.
  void _submit(BuildContext context) {
    FocusScope.of(context).unfocus();
    context.read<LoginCubit>().submit();
  }

  /// Empties the field when the Cubit drops the password. A
  /// successful sign-in first ends the autofill session, so the platform
  /// password manager can still offer to save it.
  void _onPasswordDropped(BuildContext context, LoginState state) {
    if (state.status == LoginStatus.success) TextInput.finishAutofillContext();
    _passwordController.clear();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    String? message(ValidationError? error) =>
        error == null ? null : validationMessage(l10n, error);

    return BlocConsumer<LoginCubit, LoginState>(
      listenWhen: (previous, current) =>
          previous.passwordClearCount != current.passwordClearCount,
      listener: _onPasswordDropped,
      builder: (context, state) {
        final cubit = context.read<LoginCubit>();
        final busy = state.isSubmitting || state.status == LoginStatus.success;

        return AutofillGroup(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              AppTextFormField(
                controller: _usernameController,
                label: l10n.usernameLabel,
                errorText: message(state.usernameError),
                keyboardType: TextInputType.text,
                textInputAction: TextInputAction.next,
                autofillHints: const [AutofillHints.username],
                // Usernames are Latin letters, digits, `_` and `.` (D-A65),
                // so only the typed text runs LTR; label, error and icon
                // stay RTL. Keyboard assistance is off so a username is
                // never silently corrected or completed.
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
                controller: _passwordController,
                focusNode: _passwordFocus,
                label: l10n.passwordLabel,
                errorText: message(state.passwordError),
                obscureText: true,
                // Not `visiblePassword`: on iOS that type allows Latin
                // keyboards only, with no key to switch. A password set on
                // 2026-12-12 or 13 can hold the Arabic «ـ», so the keyboard
                // must stay switchable to type it. The field itself turns
                // correction and suggestions off.
                keyboardType: TextInputType.text,
                textInputAction: TextInputAction.done,
                autofillHints: const [AutofillHints.password],
                readOnly: busy,
                startIcon: const Icon(Icons.lock_outline),
                onChanged: cubit.passwordChanged,
                onFieldSubmitted: (_) => _submit(context),
              ),
              // At the start (right in Arabic), under the field's label.
              Align(
                alignment: AlignmentDirectional.centerStart,
                child: AppTextButton(
                  label: l10n.forgotPassword,
                  onPressed: () => showForgotPasswordPopup(context),
                ),
              ),
              const SizedBox(height: 8),
              AppButton(
                label: l10n.loginButton,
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
