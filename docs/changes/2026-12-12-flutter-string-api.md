# 2026-12-12 — Flutter: all API routes in one `StringApi` class

**Source:** owner handoff "Refactor Flutter API routes class by class" (2026-12-12).
**Scope:** Flutter and its documentation, branch `merge/yousef-omar`, uncommitted. No route, verb, payload, header, dependency, Backend, Web or Debug profile change. D-P59 stays open.

## What changed

`mobile_frontend/lib/data/api/string_api.dart` is now the only place that defines the API origin value (`SHAHM_API_BASE_URL`), the `/api/v1` prefix and every endpoint path. Fixed routes are `static const String`; routes with an id are methods that encode that one segment.

| Class | Change |
|---|---|
| `StringApi` | New. 13 paths for 14 operations (availability is read and changed on one path), grouped by feature |
| `ApiConfig` | Reads `StringApi.baseUrl` and `StringApi.apiPrefix`. Validation, `baseUri` and `endpoint` behave as before. `ApiConfig.apiPrefix` and `ApiConfig.encodeSegment` moved to `StringApi`, so each has one definition |
| `ShahmApiTransport` | Comment only. `ApiConfig.endpoint` is still the single URL builder |
| `AuthApi`, `CaptainRegistrationApi`, `CaptainProfileApi`, `CaptainTrackingApi`, `CaptainOrdersApi` | Pass the named path to the transport. Nothing else changed |
| `CaptainApiSession`, repository adapters, `ConfiguredBackend` | Audited: they build no URLs. No change |

The inventory matched the handoff table; there were no further implemented routes. Map, navigation and legal links stay in their helpers.

**To add an endpoint:** add its path to the matching `StringApi` section, then use it from the feature API.

## Verification (2026-12-12)

| Check | Result |
|---|---|
| `flutter analyze` | No issues |
| `flutter test` | **1216 passed, 0 failed, 2 skipped** (1172 before + 44 new). The skipped tests are the opt-in live API tests |
| `test/string_api_test.dart` | Each of the 14 operations, on two local origins and one hosted origin: literal URL, verb, complete headers and body. Special characters in `requestId`, `offerId` and `orderRef` are encoded once. A scan fails if a route, the prefix or the define appears in code outside `StringApi` |
| iOS simulator | A debug build with `http://localhost:5149`, on a temporary simulator: the app opened the sign-in screen, and a probe calling `CaptainRegistrationApi.status` with an unknown id got the API's `401 invalid_registration_proof`. Nothing was written |

**Not checked:** an Android emulator, submitting a registration from the device, and a hosted API.
