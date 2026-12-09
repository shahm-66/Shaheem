<<<<<<< HEAD
/**
 * Map provider wiring for the presentation (composition root). Features read the active provider,
 * the Google loader and the Google search adapters from here, never from `infrastructure` directly.
 * Google is used when `VITE_GOOGLE_MAPS_API_KEY` is configured; otherwise the current
 * OpenStreetMap maps and search stay.
 */
export { loadGoogleMaps, mapProvider, type MapProviderId } from '@/infrastructure/maps/googleMaps';
export { reverseGeocode, searchGooglePlaces } from '@/infrastructure/maps/googlePlaces';
=======
export { googleMapsConfigured, loadGoogleMaps } from '@/infrastructure/maps/googleMaps';
export { createGooglePlaceSearch, reverseGeocode } from '@/infrastructure/maps/googlePlaces';
>>>>>>> origin/merge/yousef-omar
