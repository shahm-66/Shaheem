// Captain registration screen: heading, intro, the form and the way back.

import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';
import 'package:mobile_frontend/helper/translation/l10n_extension.dart';
import 'package:mobile_frontend/theme/app_color.dart';
import 'package:mobile_frontend/util/responsive/app_breakpoints.dart';
import 'package:mobile_frontend/util/routes/routes_string.dart';
import 'package:mobile_frontend/view/screens/authentication/sign_up/registration_screen/cubit/registration_cubit.dart';
import 'package:mobile_frontend/view/screens/authentication/sign_up/registration_screen/widget/registration_form.dart';
import 'package:mobile_frontend/view/widget/buttons/app_text_button.dart';
import 'package:mobile_frontend/view/widget/text/headline2.dart';
import 'package:mobile_frontend/view/widget/toast/app_toast.dart';

/// «إنشاء حساب كابتن» (D-A103), opened from Login's «ليس لدي حساب».
///
/// Expects a [RegistrationCubit] above it (provided by the `/register`
/// route). A message-level failure shows one error toast; field errors are
/// inline. Only a backend-confirmed receipt opens the waiting screen
/// (`context.go`, so Back from there never returns to a filled form). The
/// app bar's Back and «لدي حساب بالفعل» return to Login.
class RegistrationScreen extends StatelessWidget {
  const RegistrationScreen({super.key});

  void _backToLogin(BuildContext context) {
    if (context.canPop()) {
      context.pop();
    } else {
      context.go(RoutesString.login);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;

    return MultiBlocListener(
      listeners: [
        BlocListener<RegistrationCubit, RegistrationState>(
          listenWhen: (previous, current) =>
              current.failure != null &&
              current.failureCount != previous.failureCount,
          listener: (context, state) => showAppToast(
            context,
            message: registrationFailureMessage(l10n, state.failure!),
            type: AppToastType.error,
          ),
        ),
        BlocListener<RegistrationCubit, RegistrationState>(
          listenWhen: (previous, current) =>
              previous.status != RegistrationSubmitStatus.submitted &&
              current.status == RegistrationSubmitStatus.submitted,
          listener: (context, _) => context.go(RoutesString.registrationStatus),
        ),
      ],
      child: GestureDetector(
        onTap: () {
          final focus = FocusScope.of(context);
          if (!focus.hasPrimaryFocus) focus.unfocus();
        },
        behavior: HitTestBehavior.opaque,
        child: Scaffold(
          appBar: AppBar(
            leading: BackButton(onPressed: () => _backToLogin(context)),
          ),
          body: SafeArea(
            child: Center(
              child: SingleChildScrollView(
                padding: EdgeInsets.symmetric(
                  horizontal: AppBreakpoints.screenPadding(context),
                  vertical: 16,
                ),
                keyboardDismissBehavior:
                    ScrollViewKeyboardDismissBehavior.onDrag,
                child: ConstrainedBox(
                  constraints: BoxConstraints(
                    maxWidth: AppBreakpoints.formMaxWidth(context),
                  ),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Semantics(
                        header: true,
                        child: Headline2(
                          title: l10n.registrationTitle,
                          textAlign: TextAlign.center,
                        ),
                      ),
                      const SizedBox(height: 8),
                      Text(
                        l10n.registrationIntro,
                        textAlign: TextAlign.center,
                        style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                          color: AppColor.textSecondary,
                        ),
                      ),
                      const SizedBox(height: 24),
                      const RegistrationForm(),
                      const SizedBox(height: 8),
                      Center(
                        child: AppTextButton(
                          label: l10n.registrationHaveAccount,
                          onPressed: () => _backToLogin(context),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
