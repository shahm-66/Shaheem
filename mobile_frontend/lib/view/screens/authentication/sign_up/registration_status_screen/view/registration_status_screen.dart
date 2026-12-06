// Registration waiting screen: pending, approved, rejected, retry states.

import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';
import 'package:mobile_frontend/helper/date/date_time_format.dart';
import 'package:mobile_frontend/helper/money/jod_format.dart';
import 'package:mobile_frontend/helper/translation/generated/app_localizations.dart';
import 'package:mobile_frontend/helper/translation/l10n_extension.dart';
import 'package:mobile_frontend/theme/app_color.dart';
import 'package:mobile_frontend/util/routes/routes_string.dart';
import 'package:mobile_frontend/domain/entities/captain_registration.dart';
import 'package:mobile_frontend/view/screens/authentication/sign_up/registration_status_screen/cubit/registration_status_cubit.dart';
import 'package:mobile_frontend/view/widget/buttons/app_text_button.dart';
import 'package:mobile_frontend/view/widget/status/app_status_message.dart';

/// «حالة طلب التسجيل» (D-A103).
///
/// Expects a [RegistrationStatusCubit] above it (the `/registration-status`
/// route). It checks once when shown and again (coalesced) whenever the app
/// returns to the foreground; «تحديث الحالة» checks on demand. There is no
/// periodic polling. It has no Back button: it is the root of the
/// unauthenticated waiting flow, and a pending applicant has no session, so
/// the router keeps every protected route (Home included) closed whatever
/// the navigation. Approval offers the normal Login screen; rejection and
/// an untracked request return to Login after the stored reference is
/// forgotten.
class RegistrationStatusScreen extends StatefulWidget {
  const RegistrationStatusScreen({super.key});

  @override
  State<RegistrationStatusScreen> createState() =>
      _RegistrationStatusScreenState();
}

class _RegistrationStatusScreenState extends State<RegistrationStatusScreen> {
  late final AppLifecycleListener _lifecycle;

  @override
  void initState() {
    super.initState();
    final cubit = context.read<RegistrationStatusCubit>();
    unawaited(cubit.refresh());
    _lifecycle = AppLifecycleListener(
      onResume: () => unawaited(cubit.refresh()),
    );
  }

  @override
  void dispose() {
    _lifecycle.dispose();
    super.dispose();
  }

  Future<void> _leave({required bool acknowledge}) async {
    final cubit = context.read<RegistrationStatusCubit>();
    if (acknowledge) await cubit.acknowledge();
    if (mounted) context.go(RoutesString.login);
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;

    return Scaffold(
      appBar: AppBar(
        automaticallyImplyLeading: false,
        title: Text(l10n.registrationStatusTitle),
      ),
      body: SafeArea(
        child: BlocBuilder<RegistrationStatusCubit, RegistrationStatusState>(
          builder: (context, state) {
            final cubit = context.read<RegistrationStatusCubit>();
            return switch (state) {
              RegistrationStatusLoading() => AppStatusMessage(
                icon: Icons.hourglass_empty,
                title: l10n.loading,
                isLoading: true,
              ),
              RegistrationStatusUnavailable(:final issue) => _WithLoginLink(
                onLogin: () => _leave(acknowledge: false),
                label: l10n.registrationBackToLogin,
                child: AppStatusMessage(
                  icon: Icons.cloud_off_outlined,
                  title: l10n.registrationStatusUnavailableTitle,
                  message: registrationIssueMessage(l10n, issue),
                  actionLabel: l10n.retry,
                  onAction: () => unawaited(cubit.refresh()),
                ),
              ),
              RegistrationStatusUntracked() => AppStatusMessage(
                icon: Icons.link_off,
                title: l10n.registrationUntrackedTitle,
                message: l10n.registrationUntrackedMessage,
                actionLabel: l10n.registrationBackToLogin,
                onAction: () => _leave(acknowledge: true),
              ),
              RegistrationStatusReady() => _ReadyView(
                state: state,
                onRefresh: () => unawaited(cubit.refresh()),
                onSignIn: () => _leave(acknowledge: true),
                onBackToLogin: () => _leave(acknowledge: true),
              ),
            };
          },
        ),
      ),
    );
  }
}

/// A known status: pending (with refresh), approved (sign in) or rejected.
class _ReadyView extends StatelessWidget {
  const _ReadyView({
    required this.state,
    required this.onRefresh,
    required this.onSignIn,
    required this.onBackToLogin,
  });

  final RegistrationStatusReady state;
  final VoidCallback onRefresh;
  final VoidCallback onSignIn;
  final VoidCallback onBackToLogin;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final status = state.status;
    final submitted = l10n.registrationSubmittedAt(
      ltrIsolate(formatLocalDateTime(status.submittedAt)),
    );

    final Widget block = switch (status.state) {
      CaptainRegistrationState.pending => AppStatusMessage(
        icon: Icons.schedule,
        title: l10n.registrationPendingTitle,
        message: '${l10n.registrationPendingMessage}\n$submitted',
        actionLabel: l10n.registrationRefresh,
        // Disabled-looking spinner while a refresh runs; taps are coalesced.
        isLoading: state.isRefreshing,
        onAction: onRefresh,
      ),
      CaptainRegistrationState.approved => AppStatusMessage(
        icon: Icons.verified_outlined,
        title: l10n.registrationApprovedTitle,
        message: l10n.registrationApprovedMessage,
        actionLabel: l10n.registrationApprovedAction,
        onAction: onSignIn,
      ),
      CaptainRegistrationState.rejected => AppStatusMessage(
        icon: Icons.block_outlined,
        title: l10n.registrationRejectedTitle,
        message: l10n.registrationRejectedMessage,
        actionLabel: l10n.registrationBackToLogin,
        onAction: onBackToLogin,
      ),
    };

    return Column(
      children: [
        Expanded(child: block),
        if (state.refreshFailure != null)
          Padding(
            padding: const EdgeInsets.fromLTRB(24, 0, 24, 16),
            child: Semantics(
              liveRegion: true,
              child: Text(
                '${l10n.registrationRefreshFailed} '
                '${registrationIssueMessage(l10n, state.refreshFailure!)}',
                textAlign: TextAlign.center,
                style: Theme.of(
                  context,
                ).textTheme.bodySmall?.copyWith(color: AppColor.error),
              ),
            ),
          ),
        if (status.state == CaptainRegistrationState.pending)
          Padding(
            padding: const EdgeInsets.only(bottom: 16),
            child: AppTextButton(
              label: l10n.registrationBackToLogin,
              onPressed: () => context.go(RoutesString.login),
            ),
          ),
      ],
    );
  }
}

/// Puts a secondary «العودة لتسجيل الدخول» link under a status block.
class _WithLoginLink extends StatelessWidget {
  const _WithLoginLink({
    required this.child,
    required this.onLogin,
    required this.label,
  });

  final Widget child;
  final VoidCallback onLogin;
  final String label;

  @override
  Widget build(BuildContext context) => Column(
    children: [
      Expanded(child: child),
      Padding(
        padding: const EdgeInsets.only(bottom: 16),
        child: AppTextButton(label: label, onPressed: onLogin),
      ),
    ],
  );
}

/// Localized text for a failed status check.
String registrationIssueMessage(
  AppLocalizations l10n,
  RegistrationStatusIssue issue,
) => switch (issue) {
  RegistrationStatusIssue.connectivity => l10n.registrationConnectivity,
  RegistrationStatusIssue.serviceUnavailable =>
    l10n.registrationServiceUnavailable,
  RegistrationStatusIssue.throttled => l10n.registrationThrottled,
  RegistrationStatusIssue.notConfigured => l10n.registrationNotConfigured,
  RegistrationStatusIssue.unexpected => l10n.registrationUnexpected,
};
