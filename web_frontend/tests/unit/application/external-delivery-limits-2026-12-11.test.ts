// D-A116 (2026-12-11): the external order's text limits use one count across web, server and PostgreSQL:
// Unicode code points of the trimmed stored values. The «، » shown between address and building
// details is presentation only and is not counted.
import { describe, expect, it } from 'vitest';
import { deliveryNotesTooLong, externalDestinationError, type DestinationPoint } from '@/application/externalDelivery';
import { textLength } from '@/domain/textLength';

const point = (address: string, placeId: string | null = null): DestinationPoint => ({ position: { lat: 31.95, lng: 35.91 }, address, placeId });

describe('textLength', () => {
  it('counts code points, so an emoji counts once', () => {
    expect(textLength('🏠')).toBe(1);
    expect('🏠'.length).toBe(2);
    expect(textLength('عمارة 4')).toBe(7);
    expect(textLength('')).toBe(0);
    expect(textLength(null)).toBe(0);
  });
});

describe('external destination limits (D-A116)', () => {
  it('sums the trimmed address and building details, without the display separator', () => {
    // 250 + 250 = 500 exactly: accepted, although the joined display text would be 502 characters.
    expect(externalDestinationError(point('ع'.repeat(250)), 'ب'.repeat(250))).toBeNull();
    expect(externalDestinationError(point('ع'.repeat(250)), 'ب'.repeat(251))?.field).toBe('buildingDetails');
    // Surrounding spaces are not stored, so they are not counted.
    expect(externalDestinationError(point(`  ${'ع'.repeat(250)}  `), `  ${'ب'.repeat(250)}  `)).toBeNull();
  });

  it('counts emoji once, like the server', () => {
    expect(externalDestinationError(point('🏠'.repeat(250)), 'ب'.repeat(250))).toBeNull();
    expect(externalDestinationError(point('🏠'.repeat(300)), 'ب'.repeat(201))?.message).toBe('العنوان وتفاصيل البناية يتجاوزان 500 حرف.');
  });

  it('needs an address or building details, and a place id of at most 300 characters', () => {
    expect(externalDestinationError(point('  '), '   ')?.field).toBe('buildingDetails');
    expect(externalDestinationError(point(''), 'عمارة 4')).toBeNull();
    expect(externalDestinationError(point('شارع', 'p'.repeat(300)), '')).toBeNull();
    expect(externalDestinationError(point('شارع', 'p'.repeat(301)), '')?.field).toBe('destination');
  });

  it('limits trimmed notes to 500 characters, emoji counted once', () => {
    expect(deliveryNotesTooLong('📦'.repeat(500))).toBe(false);
    expect(deliveryNotesTooLong(` ${'م'.repeat(500)} `)).toBe(false);
    expect(deliveryNotesTooLong('م'.repeat(501))).toBe(true);
    expect(deliveryNotesTooLong(undefined)).toBe(false);
  });
});
