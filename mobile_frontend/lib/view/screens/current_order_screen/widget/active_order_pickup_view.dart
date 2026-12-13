// Current Order, pickup leg: the merchant, the stage action and the button
// that opens Google Maps (D-A62, D-A81, D-A123).

import 'package:flutter/material.dart';
import 'package:mobile_frontend/helper/translation/l10n_extension.dart';
import 'package:mobile_frontend/theme/app_color.dart';
import 'package:mobile_frontend/util/responsive/app_breakpoints.dart';
import 'package:mobile_frontend/view/screens/current_order_screen/cubit/current_order_cubit.dart';
import 'package:mobile_frontend/view/screens/current_order_screen/widget/order_command_notice.dart';
import 'package:mobile_frontend/view/widget/buttons/app_button.dart';
import 'package:mobile_frontend/view/widget/buttons/app_text_button.dart';
import 'package:phosphor_icons/phosphor_icons.dart';

/// The pickup leg (`accepted` / `heading_to_pickup`, one presentation):
/// the merchant card, the primary action — «وصلت للمتجر» until the server
/// records the arrival, then «تم الاستلام» (owner decision 2026-12-02) — and
/// «فتح في خرائط Google». There is no cancel or reject action for the captain.
///
/// There is no in-app map, route, travel time or captain position (D-A123):
/// Google Maps shows them. The merchant card and the pickup action are always
/// shown. Without valid merchant coordinates only the Google Maps button is
/// disabled, with the reason and a refresh under it; there is never a default
/// point. The destination is always the merchant.
///
/// Presentation only: every callback is handled by the Cubit or the page.
class ActiveOrderPickupView extends StatelessWidget {
  const ActiveOrderPickupView({
    super.key,
    required this.state,
    required this.onRefresh,
    required this.onArriveAtPickup,
    required this.onConfirmPickup,
    required this.onOpenNavigation,
    required this.onCheckStatus,
  });

  final CurrentOrderActive state;

  /// Looks the order up again (it may have gained coordinates).
  final VoidCallback onRefresh;

  /// Records «وصلت للمتجر» (before the arrival is recorded).
  final VoidCallback onArriveAtPickup;

  /// Sends the pickup confirmation directly (no verification code), only
  /// offered after the server recorded the arrival.
  final VoidCallback onConfirmPickup;

  /// Opens Google Maps navigation to the merchant.
  final VoidCallback onOpenNavigation;

  /// Reconciles an unconfirmed pickup.
  final VoidCallback onCheckStatus;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final pickup = state.pickup;
    final padding = AppBreakpoints.screenPadding(context);
    final command = state.command;
    final arrived = state.order.hasArrivedAtPickup;
    // The one primary action of this leg depends on the recorded arrival.
    final stepAction = arrived
        ? OrderWorkflowAction.confirmPickup
        : OrderWorkflowAction.arriveAtPickup;
    final pickupCommand = command?.action == stepAction ? command : null;
    // An unknown outcome blocks a resend until it is reconciled.
    final blocked = pickupCommand?.needsReconciliation ?? false;

    return SingleChildScrollView(
      padding: EdgeInsets.symmetric(horizontal: padding, vertical: 16),
      child: Center(
        child: ConstrainedBox(
          constraints: BoxConstraints(
            maxWidth: AppBreakpoints.formMaxWidth(context),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              _PickupCard(state: state),
              const SizedBox(height: 12),
              // One tap sends the command; while it is being sent the
              // button shows its spinner and ignores taps (the Cubit
              // also refuses a second command).
              if (arrived) ...[
                Text(
                  l10n.pickupArrivedNote,
                  style: Theme.of(context).textTheme.bodyMedium,
                ),
                const SizedBox(height: 8),
              ],
              AppButton(
                label: arrived
                    ? l10n.pickupConfirmAction
                    : l10n.pickupArriveAction,
                icon: Icon(
                  arrived
                      ? PhosphorIconsRegular.package
                      : PhosphorIconsRegular.storefront,
                ),
                isLoading: state.isSending,
                onPressed: blocked
                    ? null
                    : (arrived ? onConfirmPickup : onArriveAtPickup),
              ),
              // The pickup outcome (not sent, rejected, unknown) stays
              // visible under the button; unknown adds the status check.
              if (pickupCommand != null)
                OrderCommandNotice(
                  feedback: pickupCommand,
                  onCheckStatus: onCheckStatus,
                ),
              const SizedBox(height: 4),
              AppTextButton(
                label: l10n.openInGoogleMaps,
                icon: const Icon(PhosphorIconsRegular.navigationArrow),
                onPressed: pickup == null ? null : onOpenNavigation,
              ),
              if (pickup == null)
                _PickupLocationMissing(
                  restaurantName: state.order.restaurantName,
                  onRefresh: onRefresh,
                ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Merchant name, the "pickup point" label and any pickup instructions.
class _PickupCard extends StatelessWidget {
  const _PickupCard({required this.state});

  final CurrentOrderActive state;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final textTheme = Theme.of(context).textTheme;
    final instructions = state.order.pickupInstructions?.trim();

    return DecoratedBox(
      decoration: BoxDecoration(
        color: Theme.of(context).colorScheme.surface,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: AppColor.divider),
      ),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const ExcludeSemantics(
              child: Icon(
                PhosphorIconsFill.storefront,
                size: 32,
                color: AppColor.primary,
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    l10n.pickupPointLabel,
                    style: textTheme.labelLarge?.copyWith(
                      color: AppColor.textSecondary,
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    state.order.restaurantName,
                    style: textTheme.titleMedium?.copyWith(
                      color: AppColor.textPrimary,
                      fontWeight: FontWeight.bold,
                    ),
                  ),
                  if (instructions != null && instructions.isNotEmpty) ...[
                    const SizedBox(height: 8),
                    Text(
                      l10n.pickupInstructionsLabel,
                      style: textTheme.labelMedium?.copyWith(
                        color: AppColor.textSecondary,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      instructions,
                      style: textTheme.bodyMedium?.copyWith(
                        color: AppColor.textPrimary,
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Why Google Maps cannot open: the server sent no usable merchant point.
/// The order itself stays active and usable. Announced as a live region.
class _PickupLocationMissing extends StatelessWidget {
  const _PickupLocationMissing({
    required this.restaurantName,
    required this.onRefresh,
  });

  final String restaurantName;

  /// Reads the order again; it may have gained coordinates.
  final VoidCallback onRefresh;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final textTheme = Theme.of(context).textTheme;
    return Padding(
      padding: const EdgeInsets.only(top: 12),
      child: Semantics(
        container: true,
        liveRegion: true,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              l10n.pickupLocationInvalidTitle,
              style: textTheme.titleSmall?.copyWith(
                color: AppColor.textPrimary,
              ),
            ),
            const SizedBox(height: 4),
            Text(
              l10n.pickupLocationInvalidMessage(restaurantName),
              style: textTheme.bodyMedium?.copyWith(
                color: AppColor.textSecondary,
              ),
            ),
            AppTextButton(label: l10n.refresh, onPressed: onRefresh),
          ],
        ),
      ),
    );
  }
}
