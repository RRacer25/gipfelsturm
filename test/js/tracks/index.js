// Streckenverzeichnis. Neue Strecken: Datei anlegen und hier eintragen.
import adlerkamm from './adlerkamm.js';
import snowpark from './snowpark.js';
import freestyle from './freestyle.js';
import endless from './endless.js';

export const TRACKS = [adlerkamm, snowpark, freestyle, endless];
export const trackById = (id) => TRACKS.find((t) => t.id === id) || TRACKS[0];
