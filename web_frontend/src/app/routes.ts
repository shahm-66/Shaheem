/**
 * Route roots shared by the router and the screens (2026-12-07, real web login).
 *
 * - `/login` and `/admin/*` are the **real** Admin entry and Admin area, guarded by the backend
 *   session (`RequireBackendAdmin`): the SHAHM API decides who is signed in.
 * - `/demo/login` and `/demo/admin/*` are the explicit **demo** entry and the prototype's Admin
 *   screens on localStorage data, guarded by the demo session only. The two never share a session.
 * - `/merchant/connect` and `/merchant/live/*` are the real Merchant entry and portal; the demo
 *   Merchant (`/merchant/*`) and Captain (`/captain`) screens stay behind the demo session.
 */
export const REAL_LOGIN = '/login';
export const REAL_ADMIN = '/admin';
export const DEMO_LOGIN = '/demo/login';
export const DEMO_ADMIN = '/demo/admin';
export const MERCHANT_CONNECT = '/merchant/connect';
