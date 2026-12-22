// Endless Freeride: kein festes Ziel, das Gelände entsteht beim Fahren.
export default {
  id: 'endless',
  name: 'Endless Freeride',
  subtitle: 'Unendlich · zufällig erzeugt',
  difficulty: 'schwarz',
  endless: true,
  description:
    'Ein Berg ohne Ende: Pisten mit Abzweigungen, Tiefschnee-Felder, kleine Wälder mit versteckten Schneisen, Felsen, natürliche Kicker, Schluchten und Park-Abschnitte. Fahr, so weit du willst – Esc beendet die Fahrt.',
  seed: 9001,
  challenges: [
    { type: 'score', value: 20000, label: '20.000 Punkte in einer Fahrt' },
    { type: 'trick', value: 2500, label: 'Ein Trick mit 2.500 Punkten' },
    { type: 'grind', value: 4, label: '4 Sekunden auf Rails in einer Fahrt' },
  ],
};
