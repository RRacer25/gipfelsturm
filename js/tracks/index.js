// Streckenverzeichnis. Neue Strecken: Datei anlegen und hier eintragen.
import adlerkamm from './adlerkamm.js';
import snowpark from './snowpark.js';
import freestyle from './freestyle.js';

export const TRACKS = [adlerkamm, snowpark, freestyle];
export const trackById = (id) => TRACKS.find((t) => t.id === id) || TRACKS[0];
