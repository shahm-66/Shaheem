# SHAHM Captain app

The Flutter app for SHAHM Captains. Arabic, right to left.

```bash
flutter run --dart-define=SHAHM_API_BASE_URL=http://localhost:5149   # iOS simulator, local Debug API
flutter analyze
flutter test
```

- Use `http://10.0.2.2:5149` on an Android emulator. Without the define, sign-in and registration say the service is not available.
- Start the local API first: [local runbook](../docs/backend/LOCAL_DEVELOPMENT.md#flutter-debug-launchers).
- Documentation: [`docs/README.md`](docs/README.md). What works today: [integration status](../docs/frontend/mobile/INTEGRATION_AND_STATUS.md). Working rules: [`CLAUDE.md`](CLAUDE.md).
