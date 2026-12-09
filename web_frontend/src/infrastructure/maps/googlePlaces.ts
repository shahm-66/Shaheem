import { isValidLatLng } from '@/domain/geo';
import type { LatLng } from '@/domain/types';
import type { PlaceCandidate, PlaceSearcher } from '../placeSearch';
import { loadGoogleMaps } from './googleMaps';

/**
 * Google Maps Platform search adapters (owner, 2026-12-06), behind the same `PlaceSearcher` port
 * as the OpenStreetMap search:
 * - `searchGooglePlaces`: Places API (New) autocomplete (shop name, area, place or address), Arabic,
 *   ranked near Amman but never limited to it for merchant registration. A suggestion's coordinates
 *   are fetched only when it is chosen (one Place Details call, same session token).
 * - `reverseGeocode`: the formatted address of a tapped point (Geocoding API), or null.
 * Results are data from Google; nothing here stores them.
 */

type GoogleLoader = () => Promise<typeof google.maps>;

/** Ranks results near Amman (50 km). A bias, not a filter. */
const AMMAN_BIAS = { center: { lat: 31.9539, lng: 35.9106 }, radius: 50_000 };
const MAX_RESULTS = 6;

const abortError = () => Object.assign(new Error('aborted'), { name: 'AbortError' });

export function createGooglePlaceSearch(load: GoogleLoader = () => loadGoogleMaps()): PlaceSearcher {
  let token: google.maps.places.AutocompleteSessionToken | null = null;
  return async (query, signal) => {
    const maps = await load();
    if (signal.aborted) throw abortError();
    const { AutocompleteSuggestion, AutocompleteSessionToken } = maps.places;
    token ??= new AutocompleteSessionToken();
    const session = token;
    const { suggestions } = await AutocompleteSuggestion.fetchAutocompleteSuggestions({
      input: query,
      sessionToken: session,
      language: 'ar',
      region: 'jo',
      locationBias: AMMAN_BIAS,
    });
    if (signal.aborted) throw abortError();
    return suggestions
      .map((s) => s.placePrediction)
      .filter((p): p is google.maps.places.PlacePrediction => !!p)
      .slice(0, MAX_RESULTS)
      .map<PlaceCandidate>((p) => ({
        id: p.placeId,
        name: p.mainText?.text ?? p.text.text,
        context: p.secondaryText?.text ?? '',
        locate: async () => {
          const place = p.toPlace();
          await place.fetchFields({ fields: ['location'] });
          token = null; // a chosen result ends the billing session
          const point = place.location ? { lat: place.location.lat(), lng: place.location.lng() } : null;
          if (!point || !isValidLatLng(point)) throw new Error('place has no location');
          return point;
        },
      }));
  };
}

<<<<<<< HEAD
export const searchGooglePlaces: PlaceSearcher = createGooglePlaceSearch();

=======
>>>>>>> origin/merge/yousef-omar
/** The formatted address of a point, or null when Google has none or the call fails. Never throws. */
export async function reverseGeocode(point: LatLng, load: GoogleLoader = () => loadGoogleMaps()): Promise<string | null> {
  try {
    const maps = await load();
    const { results } = await new maps.Geocoder().geocode({ location: point, language: 'ar' });
    return results[0]?.formatted_address ?? null;
  } catch {
    return null;
  }
}
