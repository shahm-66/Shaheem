// Typed failures that wallet data sources report to the domain.

/// Base type for failures while reading the wallet.
sealed class WalletException implements Exception {
  const WalletException();
}

/// No wallet backend is connected yet (development placeholder). Nothing
/// was read. Distinct from a zero balance or an empty history.
final class WalletBackendNotConfiguredException extends WalletException {
  const WalletBackendNotConfiguredException();
}

/// The device has no usable internet.
final class WalletNetworkUnavailableException extends WalletException {
  const WalletNetworkUnavailableException();
}

/// The server has no wallet for this captain. Every captain account is
/// created with one, so this is an account problem for Admin: never a zero
/// balance and never an empty history.
final class WalletMissingException extends WalletException {
  const WalletMissingException();
}

/// The captain's session ended; they must sign in again.
final class WalletSessionEndedException extends WalletException {
  const WalletSessionEndedException();
}

/// The server refused this account's wallet read.
final class WalletAccessDeniedException extends WalletException {
  const WalletAccessDeniedException();
}

/// The backend could not be reached or failed.
final class WalletServiceUnavailableException extends WalletException {
  const WalletServiceUnavailableException();
}
