// Streckenverzeichnis. Neue Strecken: Datei anlegen und hier eintragen.
import adlerkamm from './adlerkamm.js';

export const TRACKS = [adlerkamm];
export const trackById = (id) => TRACKS.find((t) => t.id === id) || TRACKS[0];
