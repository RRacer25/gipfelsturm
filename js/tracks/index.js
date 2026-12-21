// Streckenverzeichnis. Neue Strecken: Datei anlegen und hier eintragen.
import adlerkamm from './adlerkamm.js';
import snowpark from './snowpark.js';

export const TRACKS = [adlerkamm, snowpark];
export const trackById = (id) => TRACKS.find((t) => t.id === id) || TRACKS[0];
