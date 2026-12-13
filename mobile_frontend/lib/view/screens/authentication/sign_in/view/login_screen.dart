// Login screen: composition of logo, heading, form, the «ليس لدي حساب»
// registration entry and the Terms & Conditions action.

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';
import 'package:mobile_frontend/helper/legal/legal_page_launcher.dart';
import 'package:mobile_frontend/helper/translation/l10n_extension.dart';
import 'package:mobile_frontend/theme/app_color.dart';
import 'package:mobile_frontend/util/images.dart';
import 'package:mobile_frontend/util/responsive/app_breakpoints.dart';
import 'package:mobile_frontend/util/routes/routes_string.dart';
import 'package:mobile_frontend/view/screens/authentication/sign_in/cubit/login_cubit.dart';
import 'package:mobile_frontend/view/screens/authentication/sign_in/widget/debug_preview_button.dart';
import 'package:mobile_frontend/view/screens/authentication/sign_in/widget/login_failure_message.dart';
import 'package:mobile_frontend/view/screens/authentication/sign_in/widget/login_form.dart';
import 'package:mobile_frontend/view/screens/authentication/sign_in/widget/login_terms_action.dart';
import 'package:mobile_frontend/view/widget/buttons/app_text_button.dart';
import 'package:mobile_frontend/view/widget/text/body_text1.dart';

import 'package:mobile_frontend/view/widget/text/headline2.dart';

import 'package:mobile_frontend/view/widget/toast/app_toast.dart';

/// Username/password sign-in.
///
/// Expects a [LoginCubit] above it (provided by the `/login` route). This
/// file only composes the layout and turns submission failures into error
/// toasts; field errors are shown inline by [LoginForm]. It never navigates:
/// a successful sign-in authenticates the session and the router opens Home.
///
/// Below the form, «ليس لدي حساب» opens Captain self-registration
/// (`/register`, D-A103; it replaced the former contact-administration
/// popup). Under it,
/// «الشروط والأحكام» opens the Terms page inside the app only, or a popup
/// saying it is not available ([LoginTermsAction]); it is not a consent
/// step.
///
/// [onDebugPreview] is TEMPORARY: when set, and only in debug builds, a
/// clearly marked preview button is shown under everything else.
///
/// Layout: scrolls when the keyboard is open or the screen is short, and
/// keeps the form at a comfortable width on tablets and desktops
/// ([AppBreakpoints.formMaxWidth]). Tapping outside a field hides the
/// keyboard.
class LoginScreen extends StatelessWidget {
  const LoginScreen({
    super.key,
    this.onDebugPreview,
    this.legalPageLauncher = const LegalPageLauncher(),
  });

  /// Opens the Terms page in-app; the default reads the central
  /// `LegalLinks` configuration. Injectable for tests.
  final LegalPageLauncher legalPageLauncher;

  // TODO(debug-preview): remove this parameter and the button below once a
  // real backend sign-in exists.
  /// TEMPORARY: opens the main shell for development. Supplied by the
  /// `/login` route; null hides the button.
  final VoidCallback? onDebugPreview;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;

    return BlocListener<LoginCubit, LoginState>(
      // A new failure (even the same kind again) shows a toast once.
      listenWhen: (previous, current) =>
          current.failure != null &&
          current.failureCount != previous.failureCount,
      listener: (context, state) => showAppToast(
        context,
        message: loginFailureMessage(l10n, state.failure!),
        type: AppToastType.error,
      ),
      child: GestureDetector(
        // Tapping outside the fields hides the keyboard (R05: Flutter's
        // focus API directly; the former AppTools wrapper did the same).
        onTap: () {
          final focus = FocusScope.of(context);
          if (!focus.hasPrimaryFocus) focus.unfocus();
        },
        behavior: HitTestBehavior.opaque,
        child: Scaffold(
          body: SafeArea(
            child: Center(
              child: SingleChildScrollView(
                padding: EdgeInsets.symmetric(
                  horizontal: AppBreakpoints.screenPadding(context),
                  vertical: 24,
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
                      Center(
                        child: Column(
                          children: [
                            Image.asset(
                              AppImages.logo,
                              width: 180,
                              fit: BoxFit.contain,
                              semanticLabel: l10n.appName,
                            ),
                            SizedBox(width: 8),
                            BodyText1(
                              title: l10n.companyWordmark,
                              fontWeight: FontWeight.w500,
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(height: 24),
                      Semantics(
                        header: true,
                        child: Headline2(
                          title: l10n.loginTitle,
                          textAlign: TextAlign.center,
                        ),
                      ),
                      const SizedBox(height: 32),
                      const LoginForm(),
                      const SizedBox(height: 16),
                      // Pushed, so Back from the form returns to Login. Login
                      // stays alive underneath, so a typed password is
                      // dropped first.
                      Center(
                        child: AppTextButton(
                          label: l10n.noAccountAction,
                          onPressed: () {
                            context.read<LoginCubit>().clearPassword();
                            context.push(RoutesString.register);
                          },
                        ),
                      ),
                      Container(
                        height: 1,
                        width: MediaQuery.sizeOf(context).width * 0.1,
                        color: AppColor.divider,
                      ),
                      Center(
                        child: LoginTermsAction(
                          legalPageLauncher: legalPageLauncher,
                        ),
                      ),
                      // kDebugMode is a compile-time constant: in profile
                      // and release builds this branch is removed entirely.
                      if (kDebugMode && onDebugPreview != null) ...[
                        const SizedBox(height: 16),
                        DebugPreviewButton(onPressed: onDebugPreview!),
                      ],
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
