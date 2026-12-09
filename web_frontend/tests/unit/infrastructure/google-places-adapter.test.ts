// D-A113 §6: the Google Places adapter behind the `PlaceSearcher` port (tests ported from Omar's
// `merchant-google-map-2026-12-06`, adapted to our `createGooglePlaceSearch(load)` factory).
import { describe, expect, it, vi } from 'vitest';
import type { LatLng } from '@/domain/types';
import { createGooglePlaceSearch, reverseGeocode } from '@/infrastructure/maps/googlePlaces';

function fakePlaces(predictions: Array<{ placeId: string; main: string; secondary?: string; location?: LatLng | null }>) {
  const fetchFields = vi.fn(async () => ({}));
  const fetchAutocompleteSuggestions = vi.fn(async () => ({
    suggestions: predictions.map((p) => ({
      placePrediction: {
        placeId: p.placeId,
        text: { text: p.main },
        mainText: { text: p.main },
        secondaryText: p.secondary ? { text: p.secondary } : null,
        toPlace: () => ({ fetchFields, location: p.location ? { lat: () => p.location!.lat, lng: () => p.location!.lng } : null }),
      },
    })),
  }));
  const maps = {
    places: { AutocompleteSuggestion: { fetchAutocompleteSuggestions }, AutocompleteSessionToken: class {} },
  } as unknown as typeof google.maps;
  return { maps, fetchAutocompleteSuggestions, fetchFields };
}

describe('Google Places adapter', () => {
  it('asks in Arabic, biased to Amman, and resolves a point only when a result is chosen', async () => {
    const f = fakePlaces([{ placeId: 'a', main: 'مطعم', secondary: 'عبدون', location: { lat: 31.95, lng: 35.88 } }]);
    const search = createGooglePlaceSearch(async () => f.maps);
    const [first] = await search('مطعم', new AbortController().signal, { bounded: false });
    expect(f.fetchAutocompleteSuggestions).toHaveBeenCalledWith(expect.objectContaining({ input: 'مطعم', language: 'ar', region: 'jo' }));
    expect(first).toMatchObject({ id: 'a', name: 'مطعم', context: 'عبدون' });
    expect(f.fetchFields).not.toHaveBeenCalled();
    await expect(first.locate()).resolves.toEqual({ lat: 31.95, lng: 35.88 });
    expect(f.fetchFields).toHaveBeenCalledWith({ fields: ['location'] });
  });

  it('a result without a location rejects instead of inventing a point', async () => {
    const f = fakePlaces([{ placeId: 'b', main: 'مكان', location: null }]);
    const [first] = await createGooglePlaceSearch(async () => f.maps)('مكان', new AbortController().signal, { bounded: false });
    await expect(first.locate()).rejects.toThrow();
  });

  it('a cancelled search rejects with AbortError', async () => {
    const f = fakePlaces([]);
    const controller = new AbortController();
    controller.abort();
    await expect(createGooglePlaceSearch(async () => f.maps)('x', controller.signal, { bounded: false })).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('reverse geocoding returns the address, or null on any failure', async () => {
    const ok = { Geocoder: class { geocode = async () => ({ results: [{ formatted_address: 'عمّان' }] }); } } as unknown as typeof google.maps;
    const broken = { Geocoder: class { geocode = async () => { throw new Error('REQUEST_DENIED'); }; } } as unknown as typeof google.maps;
    await expect(reverseGeocode({ lat: 31.9, lng: 35.9 }, async () => ok)).resolves.toBe('عمّان');
    await expect(reverseGeocode({ lat: 31.9, lng: 35.9 }, async () => broken)).resolves.toBeNull();
    await expect(reverseGeocode({ lat: 31.9, lng: 35.9 }, async () => { throw new Error('no key'); })).resolves.toBeNull();
  });
});
