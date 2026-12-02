// Brücke zur App-Hülle (Capacitor). Im Browser gibt es kein Capacitor, dann passiert hier nichts.
function isNative() { return !!globalThis.Capacitor?.isNativePlatform?.(); }
function nativePlugin(name) { return globalThis.Capacitor?.Plugins?.[name] ?? null; }

// Hallenwecker auf den aktuellen Stand bringen. Ergebnis: 'off' (aus oder kein Plugin), 'none' (keine Stempelorte), 'on'.
// Standortdaten bleiben im Gerät: hier gehen nur die Stempelorte und Texte ans Plugin, nie zurück an Firebase.
async function hallenSync({ enabled, firms, uid, clockedIn, texts }, plugin = nativePlugin('Hallenwecker')) {
  if (!plugin) return 'off';
  if (!enabled) { await plugin.disable(); return 'off'; }
  const places = (typeof hallenPlaces === 'function' ? hallenPlaces : require('./logic.js').hallenPlaces)(firms, uid);
  if (!places.length) { await plugin.disable(); return 'none'; }
  await plugin.setPlaces({ places });
  await plugin.setState({ clockedIn, texts });
  return 'on';
}

if (typeof module !== 'undefined') module.exports = { isNative, nativePlugin, hallenSync };
