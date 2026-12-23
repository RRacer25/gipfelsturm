// Inventar: dritte Ausrüstung „Bergrettung“ (Schneemobil) – erscheint nur, wenn der Server das Owner-Konto bestätigt hat.
// Wird aus ui.renderInventory() nach den Ski/Brett-Knöpfen aufgerufen.

const ICON = '<svg viewBox="0 0 40 40"><path d="M4 29h22l6-6h4l-2 4h-3l-5 5H6z" fill="currentColor"/><path d="M9 22l3-7h7l4 4h6l2 4H9z" fill="currentColor" opacity=".85"/><rect x="21" y="7" width="2" height="9" fill="currentColor"/><circle cx="22" cy="6" r="2.6" fill="#3d8bff"/><path d="M3 33h31" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>';

export function sledInventory(ui) {
  const g = ui.game;
  const r = g.rescue;
  const pick = document.getElementById('equipPick');
  if (!pick || !r) return;
  if (!r.verified) {
    // Owner-Konto, Freigabe läuft noch: kurz danach neu zeichnen (verify() zeichnet das Inventar selbst neu)
    if (r.ownerClient && !r.denied) r.verify(true);
    return;
  }
  const on = g.look.equip === 'sled';
  const b = document.createElement('button');
  b.dataset.sled = '1';
  b.className = `equip-sled${on ? ' on' : ''}`;
  b.innerHTML = `<b>${ICON}Bergrettung</b><small>Owner-Schneemobil · eigene Fahrphysik · Saltos, Loopings, Superman · Fahrten werden nicht gewertet</small>`;
  b.style.cssText = `grid-column:1/-1;min-height:0;border-color:${on ? '#fff' : '#3d8bff'};background:linear-gradient(135deg,rgba(24,44,80,.92),rgba(10,14,22,.9))`;
  if (on) for (const x of pick.querySelectorAll('[data-equip]')) x.classList.remove('on');
  b.onclick = async () => {
    g.audio.click();
    if (await r.equip()) {
      ui.renderInventory();
      ui.invMsg?.('Bergrettung ausgerüstet: jede Fahrt startet auf dem Schneemobil. F wechselt unterwegs auf Ski/Brett.', true);
    }
  };
  pick.appendChild(b);
  if (on) {
    const t = document.getElementById('invSkinTitle');
    if (t) t.textContent = `${g.look.equipBase === 'board' ? 'Snowboard' : 'Ski'}-Skins (für Fahrten ohne Schlitten)`;
  }
}
