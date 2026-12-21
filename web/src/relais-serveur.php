<?php
// RG : boîte d'échange chiffrée entre RG et l'app mobile RG Jour J, diffusion de RG
// aux régisseur·euses invité·es (lien personnel, révocable) et demandes de disponibilité
// aux intermittent·es (?d=… : page de réponse ; la clé du lien, après #, ne vient jamais ici) et
// saisie de la main courante par des invité·es (sécurité, bénévoles… : ?m=… , lien personnel, écriture seule ;
// besoins PSH et procédure VHSS avec signalement confidentiel).
// Aucune base de données : un fichier par envoi, dans le dossier « donnees » (interdit en lecture directe).
// Les contenus sont chiffrés (AES-256) par RG et l'app mobile : ce serveur ne peut pas les lire.
// Fichier généré par RG (Paramètres → Synchronisation en ligne) ; il contient seulement le haché du jeton d'accès.
const JETON_SHA256 = '@@JETON@@';
const ORIGINES = ['https://frbou.github.io'];
const MAX_FICHIER = 40 * 1024 * 1024;
const MAX_TOTAL = 400 * 1024 * 1024;   // boîte de la personne qui invite
const MAX_INVITE = 200 * 1024 * 1024;  // boîte de chaque invité·e
const MAX_PAQUET = 120 * 1024 * 1024;  // zip de RG
const VERSION_SERVEUR = 15;
const MAX_DEMANDE = 256 * 1024;  // demande de disponibilité (chiffrée)
const MAX_REPONSE = 64 * 1024;   // réponse d'un·e intermittent·e (chiffrée)
const MAX_DEMANDES = 1000;       // demandes ouvertes par boîte
const MAX_MC_INVITATION = 96 * 1024; // lien de main courante : nom, profil, projet, procédure VHSS, besoins PSH (chiffrés)
const MAX_MC_MESSAGE = 16 * 1024;    // un message de main courante (chiffré)
const MAX_MC_ATTENTE = 2000;         // messages non relevés par lien
const MAX_MC_LIENS = 2000;           // liens de main courante par boîte
const MAX_MC_CONSIGNE = 8 * 1024;    // une consigne de la régie (chiffrée)
const MAX_MC_CONSIGNES = 200;        // consignes gardées par lien (les plus anciennes partent)
const MAX_PUBLIC_IP = 6;             // page publique de signalement : envois par adresse et par heure
const MAX_PUBLIC_ATTENTE = 300;      // page publique : messages non relevés
// Clé Soutien : si SOUTIEN_EXIGE, la boîte d'un·e invité·e n'accepte d'envois qu'avec une clé Soutien
// valide (signature ECDSA P-256 vérifiée ici par OpenSSL), puis 30 jours après son expiration ; ensuite lecture seule.
const SOUTIEN_EXIGE = @@SOUTIEN_EXIGE@@;
const CLE_SOUTIEN = "-----BEGIN PUBLIC KEY-----
MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE/KtG6qw81Cj0NxikzCL0rW0T/f2y
VS41oQwllaIpYOHgMj5e6TMBrHburgodqf2nz+rdWqVSZR40gwFAHziLpQ==
-----END PUBLIC KEY-----";
const GRACE_SOUTIEN = 30 * 86400;
const ESSAIS_MAX = 10;           // clés ou liens refusés depuis une même adresse…
const BLOCAGE = 3600;            // … avant blocage pendant 1 h
const GARDE_ENVOIS = 30 * 86400; // envois non relevés effacés après 30 jours

$origine = $_SERVER['HTTP_ORIGIN'] ?? '';
if (in_array($origine, ORIGINES, true) || preg_match('#^http://(127\.0\.0\.1|localhost)(:\d+)?$#', $origine)) {
  header('Access-Control-Allow-Origin: ' . $origine);
  header('Vary: Origin');
  header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
  header('Access-Control-Allow-Headers: X-RG-Jeton, Content-Type');
  header('Access-Control-Max-Age: 86400');
}
if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') { http_response_code(204); exit; }
header('Cache-Control: no-store');
header('X-Robots-Tag: noindex, nofollow');
header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: DENY');
header('Referrer-Policy: no-referrer');
header('Strict-Transport-Security: max-age=31536000');
function reponse($code, $d) {
  http_response_code($code);
  header('Content-Type: application/json; charset=utf-8');
  header("Content-Security-Policy: default-src 'none'; frame-ancestors 'none'");
  echo json_encode($d, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
  exit;
}
function lireJson($chemin, $defaut) { return is_file($chemin) ? (json_decode(file_get_contents($chemin), true) ?: $defaut) : $defaut; }
function ecrireJson($chemin, $d) { file_put_contents($chemin, json_encode($d, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT), LOCK_EX); }
function h($t) { return htmlspecialchars((string)$t, ENT_QUOTES, 'UTF-8'); }

$dir = __DIR__ . '/donnees';
if (!is_dir($dir) && !mkdir($dir, 0700, true)) reponse(500, ['erreur' => 'Impossible de créer le dossier donnees']);
if (!is_file("$dir/.htaccess")) file_put_contents("$dir/.htaccess", "Options -Indexes\nRequire all denied\nDeny from all\n");
if (!is_file("$dir/index.html")) file_put_contents("$dir/index.html", '');
foreach (['echecs', 'boites', 'paquets', 'dispos', 'mc'] as $s) if (!is_dir("$dir/$s")) @mkdir("$dir/$s", 0700);
$fichierInvites = "$dir/invites.json";
$fichierVersion = "$dir/paquets/version.json";

// Refus (clé ou lien) : après ESSAIS_MAX refus depuis une même adresse, celle-ci est bloquée 1 h.
$ip = $_SERVER['REMOTE_ADDR'] ?? '?';
$fichierEchecs = "$dir/echecs/" . hash('sha256', $ip) . '.json';
$echecs = lireJson($fichierEchecs, []);
if (($echecs['depuis'] ?? 0) < time() - BLOCAGE) $echecs = ['n' => 0, 'depuis' => time()];
function refus($json = true) {
  global $echecs, $fichierEchecs;
  $echecs['n']++;
  file_put_contents($fichierEchecs, json_encode($echecs), LOCK_EX);
  usleep(500000);
  if ($echecs['n'] > ESSAIS_MAX) {
    header('Retry-After: ' . BLOCAGE);
    if ($json) reponse(429, ['erreur' => 'Trop d\'essais : adresse bloquée pendant 1 h']);
    page(429, 'Trop d\'essais', '<p>Trop d\'essais depuis cette connexion : réessayez dans une heure.</p>');
  }
  if ($json) reponse(401, ['erreur' => 'Clé refusée']);
  page(404, 'Lien inconnu', '<p>Ce lien n\'est pas (ou plus) valable. Demandez un nouveau lien à la personne qui vous a invité·e.</p>');
}
function page($code, $titre, $corps) {
  http_response_code($code);
  header('Content-Type: text/html; charset=utf-8');
  header("Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'");
  echo '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow"><title>' . h($titre) . ' — RGtool</title><style>'
    . 'body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;max-width:720px;margin:40px auto;padding:0 20px;color:#1b1d21;line-height:1.5}'
    . 'h1{font-size:26px;margin-bottom:4px}.sous{color:#666;margin-top:0}.boutons{display:flex;gap:12px;flex-wrap:wrap;margin:20px 0}'
    . 'a.bouton{display:inline-block;padding:12px 18px;border-radius:8px;background:#2f6fde;color:#fff;text-decoration:none;font-weight:600}'
    . 'a.bouton.second{background:#e8ecf3;color:#1b1d21}code,.lien{background:#f2f3f5;padding:2px 6px;border-radius:4px;word-break:break-all}'
    . '.lien{display:block;padding:10px;margin:8px 0;font-family:ui-monospace,Menlo,monospace;font-size:13px}h2{font-size:18px;margin-top:28px}li{margin:6px 0}.muted{color:#777;font-size:13px}.avert{background:#fff6e0;border:1px solid #f0d58c;border-radius:8px;padding:10px 12px;font-size:14px}'
    . '</style></head><body><h1>' . h($titre) . '</h1>' . $corps . '</body></html>';
  exit;
}

// Ménage (une fois sur 20) : envois jamais relevés depuis 30 jours, traces d'échecs de plus d'un jour
if (random_int(1, 20) === 1) {
  foreach (array_merge(glob("$dir/retour-*.rg") ?: [], glob("$dir/boites/*/retour-*.rg") ?: []) as $c)
    if (filemtime($c) < time() - GARDE_ENVOIS) { @unlink($c); @unlink(substr($c, 0, -3) . '.rev'); }
  foreach (glob("$dir/echecs/*.json") ?: [] as $c) if (filemtime($c) < time() - 86400) @unlink($c);
  // Demandes de disponibilité : effacées 30 jours après leur date limite
  foreach (glob("$dir/dispos/*", GLOB_ONLYDIR) ?: [] as $c) {
    $m = lireJson("$c/meta.json", []);
    if (($m['expire'] ?? 0) + GARDE_ENVOIS < time()) supprimerDossier($c);
  }
  // Liens de main courante : effacés 30 jours après leur fin
  foreach (glob("$dir/mc/*", GLOB_ONLYDIR) ?: [] as $c) {
    $m = lireJson("$c/meta.json", []);
    if (($m['expire'] ?? 0) + GARDE_ENVOIS < time()) { supprimerDossier($c); continue; }
    foreach (glob("$c/ip-*.json") ?: [] as $x) if (filemtime($x) < time() - 3600) @unlink($x);
  }
}
function tailleDossier($d) { $t = 0; foreach (glob("$d/*.rg") ?: [] as $c) $t += filesize($c); return $t; }
function supprimerDossier($d) { foreach (glob("$d/*") ?: [] as $c) is_dir($c) ? supprimerDossier($c) : @unlink($c); @rmdir($d); }
function b64url($t) { return base64_decode(strtr($t, '-_', '+/'), true); }
// Clé Soutien « RGS1.<charge>.<signature> » : renvoie ['nom', 'fin'] si la signature est bonne, sinon null.
function verifierCleSoutien($cle) {
  $p = explode('.', trim((string)$cle));
  if (count($p) !== 3 || $p[0] !== 'RGS1' || !function_exists('openssl_verify')) return null;
  $charge = b64url($p[1]); $sig = b64url($p[2]);
  if ($charge === false || $sig === false || $sig === '') return null;
  if (openssl_verify($charge, $sig, CLE_SOUTIEN, OPENSSL_ALGO_SHA256) !== 1) return null;
  $c = json_decode($charge, true);
  if (!is_array($c)) return null;
  $fin = (string)($c['fin'] ?? '');
  if ($fin !== '' && !preg_match('/^\d{4}-\d{2}-\d{2}$/', $fin)) return null;
  return ['nom' => mb_substr((string)($c['nom'] ?? ''), 0, 120), 'fin' => $fin];
}
// État du soutien d'un·e invité·e : libre (non exigé), absent, ok, grace (expirée depuis moins de 30 j), expire.
function etatSoutien($inv) {
  if (!SOUTIEN_EXIGE) return 'libre';
  $s = $inv['soutien'] ?? null;
  if (!$s) return 'absent';
  if (($s['fin'] ?? '') === '' || $s['fin'] >= gmdate('Y-m-d')) return 'ok';
  return strtotime($s['fin'] . 'T23:59:59Z') + GRACE_SOUTIEN >= time() ? 'grace' : 'expire';
}
function infosSoutien($inv) {
  return ['exige' => SOUTIEN_EXIGE, 'etat' => etatSoutien($inv), 'nom' => $inv['soutien']['nom'] ?? '', 'fin' => $inv['soutien']['fin'] ?? ''];
}
function infosPaquet() {
  global $dir, $fichierVersion;
  $v = lireJson($fichierVersion, []);
  if (!$v) return null;
  $v['systemes'] = [];
  foreach (['mac', 'windows'] as $os) if (is_file("$dir/paquets/RG-$os.zip")) $v['systemes'][$os] = filesize("$dir/paquets/RG-$os.zip");
  return $v;
}

// Page de réponse à une demande de disponibilité (servie par ?d=ID, script autorisé par nonce).
// Tout le contenu vient du déchiffrement et n'est inséré que par textContent.
const PAGE_DISPO = <<<'HTML'
<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow"><title>Disponibilités</title>
<style>
body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;max-width:640px;margin:0 auto;padding:18px 16px 60px;color:#1b1d21;line-height:1.45;background:#f6f7f9}
h1{font-size:22px;margin:6px 0 2px}.sous{color:#666;margin:0 0 14px;font-size:14px}.message{white-space:pre-wrap;background:#fff;border:1px solid #e3e5e8;border-radius:10px;padding:12px 14px;margin:12px 0}
.jour{background:#fff;border:1px solid #e3e5e8;border-radius:10px;padding:10px 12px;margin:8px 0}.jour.oui{border-color:#2e7d4f;background:#eef8f1}.jour.non{border-color:#c9cdd3;background:#f1f2f4}
.jour h3{font-size:15px;margin:0 0 4px}.ligne{font-size:13px;color:#555}.choix{display:flex;gap:8px;margin-top:8px}
.choix button{flex:1;padding:10px;border-radius:8px;border:1px solid #c9cdd3;background:#fff;font:inherit;font-weight:600;cursor:pointer}
.jour.oui .b-oui{background:#2e7d4f;border-color:#2e7d4f;color:#fff}.jour.non .b-non{background:#6b7178;border-color:#6b7178;color:#fff}
textarea{width:100%;box-sizing:border-box;font:inherit;padding:10px;border-radius:8px;border:1px solid #c9cdd3;min-height:70px}
.envoyer{width:100%;padding:14px;border:0;border-radius:10px;background:#b8452f;color:#fff;font:inherit;font-weight:700;font-size:16px;margin-top:12px;cursor:pointer}.envoyer:disabled{opacity:.5}
.outils{display:flex;gap:8px;flex-wrap:wrap;margin:10px 0}.outils button{padding:6px 10px;border-radius:99px;border:1px solid #c9cdd3;background:#fff;font:inherit;font-size:13px;cursor:pointer}
.etat{margin-top:12px;padding:10px 12px;border-radius:8px;font-size:14px}.etat.ok{background:#e2f4e8;color:#1f5c3a}.etat.ko{background:#fde8e4;color:#8a2a17}
.contact{font-size:13px;color:#555;margin-top:18px}.contact a{color:#2f6fde}.muted{color:#888;font-size:12px;margin-top:24px}
</style></head><body>
<div id="app"><p class="sous">Chargement…</p></div>
<script nonce="@@NONCE@@">
(async function () {
  const app = document.getElementById('app');
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const erreur = (t) => { app.textContent = ''; app.append(el('h1', '', 'Disponibilités'), el('div', 'etat ko', t)); };
  const id = new URLSearchParams(location.search).get('d');
  const k = new URLSearchParams(location.hash.slice(1)).get('k');
  if (!k) return erreur('Lien incomplet : ouvre le lien complet reçu par e-mail (avec la partie après #).');
  if (!window.crypto || !crypto.subtle) return erreur('Navigateur trop ancien pour cette page : essaie avec Safari, Chrome ou Firefox à jour.');
  const enc = new TextEncoder();
  const cle = await crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', enc.encode('rg-enc:' + k)), 'AES-GCM', false, ['encrypt', 'decrypt']);
  const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
  const dechiffrer = async (c) => { const t = Uint8Array.from(atob(c.slice(4)), (x) => x.charCodeAt(0)); return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: t.subarray(0, 12) }, cle, t.subarray(12)))); };
  const chiffrer = async (o) => { const iv = crypto.getRandomValues(new Uint8Array(12)); const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, cle, enc.encode(JSON.stringify(o)))); const t = new Uint8Array(12 + ct.length); t.set(iv); t.set(ct, 12); return 'rg1:' + b64(t); };
  const base = location.pathname + '?d=' + encodeURIComponent(id);
  let d, rep = null, ouverte = true;
  try {
    const r = await fetch(base + '&op=lire', { cache: 'no-store' });
    if (!r.ok) return erreur('Cette demande n\'existe plus.');
    const j = await r.json();
    d = await dechiffrer(j.demande);
    if (j.reponse) rep = await dechiffrer(j.reponse);
    ouverte = j.ouverte;
  } catch (e) { return erreur('Lien invalide ou incomplet : ouvre le lien complet reçu par e-mail.'); }
  const choix = Object.assign({}, rep && rep.jours);
  const fmtJour = (iso) => { const s = new Date(iso + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); return s[0].toUpperCase() + s.slice(1); };
  app.textContent = '';
  document.title = 'Disponibilités — ' + (d.de && d.de.nom || '');
  app.append(el('h1', '', 'Tes disponibilités'));
  app.append(el('p', 'sous', 'Demande de ' + (d.de && d.de.nom || '') + (d.pour ? ' pour ' + d.pour : '') + (d.limite ? ' · réponse souhaitée avant le ' + new Date(d.limite + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' }) : '')));
  if (d.message) app.append(el('div', 'message', d.message));
  const fige = !ouverte || !!rep; // réponse déjà envoyée : définitive
  if (!ouverte && !rep) app.append(el('div', 'etat ko', 'Cette demande est close : tu ne peux plus y répondre.'));
  const outils = el('div', 'outils');
  const liste = el('div');
  const blocs = [];
  for (const j of d.dates || []) {
    const b = el('div', 'jour');
    b.append(el('h3', '', fmtJour(j.jour)));
    for (const l of j.lignes || []) b.append(el('div', 'ligne', l));
    const c = el('div', 'choix');
    const oui = el('button', 'b-oui', '✓ Disponible'); const non = el('button', 'b-non', '✕ Pas disponible');
    oui.type = non.type = 'button';
    oui.disabled = non.disabled = fige;
    const maj = () => { b.className = 'jour' + (choix[j.jour] ? ' ' + choix[j.jour] : ''); };
    oui.onclick = () => { choix[j.jour] = 'oui'; maj(); }; non.onclick = () => { choix[j.jour] = 'non'; maj(); };
    c.append(oui, non); b.append(c); maj(); blocs.push(maj); liste.append(b);
  }
  if (!fige && (d.dates || []).length > 1) {
    const tout = (v) => () => { for (const j of d.dates) choix[j.jour] = v; blocs.forEach((f) => f()); };
    const a = el('button', '', 'Tout disponible'); a.onclick = tout('oui');
    const z = el('button', '', 'Rien de disponible'); z.onclick = tout('non');
    outils.append(a, z);
  }
  app.append(outils, liste);
  const com = el('textarea'); com.value = rep && rep.commentaire || ''; com.disabled = fige; com.maxLength = 2000;
  if (!fige) app.append(el('p', 'ligne', 'Un commentaire ? (horaires possibles, autre date…)'), com);
  else if (com.value) app.append(el('div', 'message', 'Ton commentaire : ' + com.value));
  const etat = el('div');
  if (!fige) {
    const bouton = el('button', 'envoyer', 'Envoyer ma réponse');
    bouton.onclick = async () => {
      const manque = (d.dates || []).filter((j) => !choix[j.jour]).length;
      if (manque && !confirm(manque + ' date(s) sans réponse : envoyer quand même ? Ta réponse ne pourra plus être modifiée.')) return;
      etat.className = 'etat'; etat.textContent = '';
      bouton.disabled = true;
      try {
        const r = await fetch(base + '&op=repondre', { method: 'POST', body: await chiffrer({ jours: choix, commentaire: com.value.trim(), le: new Date().toISOString() }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.erreur || 'Erreur ' + r.status);
        etat.className = 'etat ok';
        etat.textContent = 'Merci, c\'est envoyé ! Pour un changement, contacte directement ' + (d.de && d.de.nom || 'la personne qui t\'a écrit') + '.';
        bouton.remove(); outils.remove();
        liste.querySelectorAll('button').forEach((b) => { b.disabled = true; }); com.disabled = true;
        return;
      } catch (e) { etat.className = 'etat ko'; etat.textContent = 'Envoi impossible : ' + e.message + '. Vérifie ta connexion et réessaie.'; }
      bouton.disabled = false;
    };
    app.append(bouton);
  }
  app.append(etat);
  if (rep && rep.le) app.append(el('div', 'etat ok', 'Ta réponse a été envoyée le ' + new Date(rep.le).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) + '. Pour un changement, contacte directement ' + (d.de && d.de.nom || 'la personne qui t\'a écrit') + '.'));
  const ct = el('div', 'contact');
  if (d.de && (d.de.telephone || d.de.email)) {
    ct.append(document.createTextNode('Contact : ' + (d.de.nom || '') + ' '));
    if (d.de.telephone) { const a = el('a', '', d.de.telephone); a.href = 'tel:' + d.de.telephone.replace(/[^+\d]/g, ''); ct.append(a, document.createTextNode(' ')); }
    if (d.de.email) { const a = el('a', '', d.de.email); a.href = 'mailto:' + d.de.email; ct.append(a); }
    app.append(ct);
  }
  app.append(el('p', 'muted', 'Page chiffrée de bout en bout : le serveur ne voit ni les dates ni ta réponse. Réalisé avec RGtool.'));
})();
</script></body></html>
HTML;

// Page de saisie de la main courante (servie par ?m=ID, script autorisé par nonce) : écriture seule.
// Nom, profil et projet viennent du déchiffrement (clé après #) et ne sont insérés que par textContent.
// Les messages non envoyés (hors réseau) restent dans le téléphone et repartent tout seuls.
const PAGE_MC = <<<'HTML'
<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="robots" content="noindex, nofollow"><meta name="theme-color" content="#1b1d21"><title>Main courante</title>
<style>
body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;max-width:640px;margin:0 auto;padding:0 14px 60px;color:#1b1d21;line-height:1.4;background:#f6f7f9}
h1{font-size:20px;margin:12px 0 0}.sous{color:#555;margin:2px 0 10px;font-size:14px}
.onglets{position:sticky;top:0;z-index:2;display:flex;gap:6px;background:#f6f7f9;padding:8px 0;border-bottom:1px solid #e3e5e8;margin-bottom:10px}
.onglets button{flex:1;padding:10px 4px;border-radius:10px;border:1px solid #c9cdd3;background:#fff;font:inherit;font-weight:700;font-size:14px;cursor:pointer;color:#1b1d21}
.onglets button.actif{background:#1b1d21;color:#fff;border-color:#1b1d21}.onglets button.vhss.actif{background:#6b2fa0;border-color:#6b2fa0}
.sev{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:10px 0}.sev button{padding:12px 8px;border-radius:10px;border:2px solid var(--c);background:#fff;color:var(--c);font:inherit;font-weight:700;font-size:15px;cursor:pointer}
.sev button.actif{background:var(--c);color:#fff}
textarea,input[type=text],select{width:100%;box-sizing:border-box;font:inherit;font-size:16px;padding:11px;border-radius:10px;border:1px solid #c9cdd3;background:#fff;margin:4px 0}
textarea{min-height:100px}
.envoyer{width:100%;padding:15px;border:0;border-radius:10px;background:#b8452f;color:#fff;font:inherit;font-weight:700;font-size:17px;margin-top:10px;cursor:pointer}.envoyer:disabled{opacity:.45}
.puces{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0}.puces button{padding:8px 11px;border-radius:99px;border:1px solid #c9cdd3;background:#fff;font:inherit;font-size:14px;cursor:pointer;color:#1b1d21;text-align:left}
.puces button.actif{background:#1f5fa8;border-color:#1f5fa8;color:#fff}
label.l{display:block;font-weight:600;font-size:14px;margin-top:12px}
.etat{margin-top:10px;padding:10px 12px;border-radius:8px;font-size:14px}.etat.ok{background:#e2f4e8;color:#1f5c3a}.etat.ko{background:#fde8e4;color:#8a2a17}.etat.att{background:#fff6e0;color:#7a5600}
h2{font-size:15px;margin:22px 0 6px;color:#444}.msg{background:#fff;border:1px solid #e3e5e8;border-left:5px solid var(--c);border-radius:8px;padding:8px 10px;margin:6px 0;font-size:14px}
.msg .h{font-weight:700;margin-right:6px}.msg .t{white-space:pre-wrap}.msg .s{font-size:12px;color:#777}.muted{color:#888;font-size:12px;margin-top:24px}
details.conseils{background:#fff;border:1px solid #e3e5e8;border-radius:10px;padding:10px 12px;margin:6px 0}details.conseils summary{font-weight:700;cursor:pointer}details.conseils li{margin:6px 0;font-size:14px}
.urgence{display:flex;gap:8px;margin:4px 0 12px}.urgence a{flex:1;text-align:center;padding:12px 6px;border-radius:10px;background:#c0392b;color:#fff;font-weight:800;text-decoration:none;font-size:16px}
.carte{background:#fff;border:1px solid #e3e5e8;border-radius:12px;padding:14px;margin:8px 0}.carte h3{margin:0 0 8px;font-size:18px}.carte .q{font-size:19px;font-weight:700;margin:0 0 12px}
.carte ol{padding-left:20px;margin:0}.carte li{margin:8px 0}
.choix{display:flex;flex-direction:column;gap:8px;margin-top:12px}.choix button{padding:14px;border-radius:10px;border:2px solid #6b2fa0;background:#fff;color:#6b2fa0;font:inherit;font-weight:700;font-size:16px;cursor:pointer;text-align:left}
.choix button.fort{background:#6b2fa0;color:#fff}.choix button.danger{border-color:#c0392b;background:#c0392b;color:#fff}
.nav{display:flex;justify-content:space-between;margin:6px 0}.nav button{border:0;background:none;color:#6b2fa0;font:inherit;font-weight:600;cursor:pointer;padding:6px 0}
.numeros a{display:flex;gap:10px;align-items:baseline;padding:9px 0;border-top:1px solid #eee;color:#1b1d21;text-decoration:none}.numeros a b{min-width:110px;color:#c0392b;font-size:17px}.numeros a span{font-size:13px;color:#444}
.alerte{background:#fde8e4;border:1px solid #f1b5a9;border-radius:10px;padding:10px;margin-top:12px}.alerte button{width:100%;padding:13px;border:0;border-radius:10px;background:#c0392b;color:#fff;font:inherit;font-weight:800;font-size:16px;margin-top:6px;cursor:pointer}
.jour{font-size:16px;margin:18px 0 4px;color:#1b1d21}.jour .auj{color:#b8452f}.mesh{background:#fff6d6;border:1px solid #f0d58c;border-radius:8px;padding:7px 10px;font-size:14px;margin:4px 0 6px}
.evt{background:#fff;border:1px solid #e3e5e8;border-left:5px solid var(--c);border-radius:8px;padding:8px 10px;margin:5px 0;font-size:14px}.evt .hh{font-weight:700;font-variant-numeric:tabular-nums}.evt .ti{font-weight:600}.evt .li{color:#555;font-size:13px}.evt .no{white-space:pre-wrap;color:#444;font-size:13px;margin-top:3px}
.evt.moi{background:#fffbea;border-color:#f0d58c;border-left-color:var(--c)}.evt .toi{display:inline-block;background:#1b1d21;color:#fff;border-radius:99px;font-size:11px;padding:1px 7px;margin-left:6px;vertical-align:1px}.evt.passe{opacity:.5}
.csg{position:sticky;top:0;z-index:3;background:#1f5fa8;color:#fff;border-radius:0 0 12px 12px;padding:10px 14px;margin:0 -14px 8px;box-shadow:0 2px 8px rgba(0,0,0,.25);display:flex;flex-direction:column;gap:8px}
.csg .l{font-size:15px;line-height:1.35;white-space:pre-wrap}.csg .l b{display:block;font-size:13px;opacity:.9}.csg button{padding:11px;border:2px solid #fff;border-radius:10px;background:transparent;color:#fff;font:inherit;font-weight:700;font-size:16px;cursor:pointer}
details.histo{background:#eaf1fa;border:1px solid #c5d6ee;border-radius:10px;padding:8px 12px;margin:0 0 10px;font-size:14px}details.histo summary{font-weight:700;cursor:pointer;color:#1f5fa8}details.histo .c{border-top:1px solid #c5d6ee;padding:6px 0;white-space:pre-wrap}details.histo .c b{font-size:12px;color:#555;display:block}
.cache{display:none}
body.ecran{max-width:none;background:#111417;color:#e8eaed;padding:0 28px 40px;font-size:20px}
.ecran .tete{display:flex;align-items:baseline;gap:20px;padding:18px 0 12px;border-bottom:1px solid #2c3137;position:sticky;top:0;background:#111417;z-index:2}
.ecran .tete h1{font-size:30px;margin:0;flex:1;color:#fff}.ecran .horloge{font-size:44px;font-weight:800;font-variant-numeric:tabular-nums;color:#fff}
.ecran .outils{display:flex;gap:8px;align-items:center;margin:12px 0;font-size:15px;color:#9aa3ad;flex-wrap:wrap}.ecran .outils button{background:#22272d;color:#e8eaed;border:1px solid #3a4048;border-radius:8px;padding:7px 12px;font:inherit;cursor:pointer}.ecran .outils button.actif{background:#e8eaed;color:#111417}
.ecran .ligne{display:grid;grid-template-columns:118px 140px 1fr;gap:16px;align-items:baseline;padding:12px 14px;border-left:8px solid var(--c);background:#1a1e23;border-radius:8px;margin:8px 0}
.ecran .ligne .h{font-size:26px;font-weight:800;white-space:nowrap;min-width:90px;font-variant-numeric:tabular-nums}.ecran .ligne .sv{font-size:15px;font-weight:700;color:var(--c);text-transform:uppercase;letter-spacing:.03em}.ecran .ligne .sv small{display:block;color:#9aa3ad;text-transform:none;letter-spacing:0;font-weight:500}
.ecran .ligne .t{font-size:24px;white-space:pre-wrap;line-height:1.3}.ecran .ligne .a{font-size:15px;color:#9aa3ad;margin-top:3px}
.ecran .ligne.fort{background:#2a1714}.ecran .ligne.neuf{animation:neuf 2s ease-out 3}@keyframes neuf{0%{background:#4a3a10}100%{background:#1a1e23}}
.ecran .psh{display:inline-block;background:#e8eaed;color:#111417;border-radius:99px;font-size:13px;padding:1px 9px;margin-left:8px;vertical-align:3px}
.ecran .vieux{background:#5a2a10;color:#ffd9b0;border-radius:8px;padding:10px 14px;margin:10px 0}
body.public h1{font-size:24px;margin:16px 0 4px}.public .refuge{background:#f3eafa;border:1px solid #d6bdf0;color:#4a1f70;border-radius:10px;padding:10px 12px;margin:10px 0;font-size:15px}
.public .bloc{background:#fff;border:1px solid #e3e5e8;border-radius:12px;padding:14px;margin:12px 0}.public .bloc h2{margin:0 0 6px;color:#1b1d21;font-size:18px}
.public .discret{font-size:13px;color:#555}
</style></head><body>
<div id="app"><p class="sous">Chargement…</p></div>
<script nonce="@@NONCE@@">
(async function () {
  const app = document.getElementById('app');
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const erreur = (t) => { app.textContent = ''; app.append(el('h1', '', 'Main courante'), el('div', 'etat ko', t)); };
  const id = new URLSearchParams(location.search).get('m');
  const k = new URLSearchParams(location.hash.slice(1)).get('k');
  if (!k) return erreur('Lien incomplet : ouvre le lien complet reçu (avec la partie après #).');
  if (!window.crypto || !crypto.subtle) return erreur('Navigateur trop ancien pour cette page : essaie avec Safari, Chrome ou Firefox à jour.');
  const enc = new TextEncoder();
  const cle = await crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', enc.encode('rg-enc:' + k)), 'AES-GCM', false, ['encrypt', 'decrypt']);
  const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
  const dechiffrer = async (c) => { const t = Uint8Array.from(atob(c.slice(4)), (x) => x.charCodeAt(0)); return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: t.subarray(0, 12) }, cle, t.subarray(12)))); };
  const chiffrer = async (o) => { const iv = crypto.getRandomValues(new Uint8Array(12)); const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, cle, enc.encode(JSON.stringify(o)))); const t = new Uint8Array(12 + ct.length); t.set(iv); t.set(ct, 12); return 'rg1:' + b64(t); };
  const base = location.pathname + '?m=' + encodeURIComponent(id);
  const memoire = 'rg-mc-' + id;
  const lireMem = () => { try { return JSON.parse(localStorage.getItem(memoire)) || { attente: [], envoyes: [] }; } catch (e) { return { attente: [], envoyes: [] }; } };
  const ecrireMem = (m) => { try { localStorage.setItem(memoire, JSON.stringify(m)); } catch (e) {} };
  // Contenu du lien gardé chiffré sur le téléphone : la page (et son planning) s'ouvre aussi hors réseau
  const memoireInv = 'rg-mc-inv-' + id;
  let inv, ouverte = true, horsReseau = false;
  async function lireInvitation() {
    const r = await fetch(base + '&op=lire', { cache: 'no-store' });
    if (r.status === 404 || r.status === 401) return { invalide: true };
    if (!r.ok) throw new Error('Erreur ' + r.status);
    const j = await r.json();
    const o = await dechiffrer(j.invitation);
    try { localStorage.setItem(memoireInv, JSON.stringify({ invitation: j.invitation, ouverte: j.ouverte })); } catch (e) {}
    return { inv: o, ouverte: j.ouverte };
  }
  try {
    const x = await lireInvitation();
    if (x.invalide) { try { localStorage.removeItem(memoireInv); } catch (e) {} return erreur('Ce lien n\'est pas (ou plus) valable : demande un nouveau lien à la régie.'); }
    inv = x.inv; ouverte = x.ouverte;
  } catch (e) {
    try { const c = JSON.parse(localStorage.getItem(memoireInv)); inv = await dechiffrer(c.invitation); ouverte = c.ouverte; horsReseau = true; } catch (e2) {
      return erreur('Lien invalide, incomplet ou pas de réseau : ouvre le lien complet reçu, puis recharge la page.');
    }
  }
  const SEV = [['info', 'Info', '#546e7a'], ['suivre', 'À suivre', '#1f5fa8'], ['incident', 'Incident', '#b7791f'], ['urgent', 'Urgent', '#c0392b']];
  const couleur = (v) => (SEV.find((s) => s[0] === v) || SEV[0])[2];
  const pad = (n) => String(n).padStart(2, '0');
  const maintenant = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()); };
  const nouvelId = () => 'jrn_l' + Date.now().toString(36) + Array.from(crypto.getRandomValues(new Uint8Array(6)), (x) => (x % 36).toString(36)).join('');
  const bouton = (cls, txt, fn) => { const b = el('button', cls, txt); b.type = 'button'; b.onclick = fn; return b; };
  // Puces à choix multiple (ou unique) : renvoie { noeud, valeur() }
  function puces(liste, unique) {
    const choisis = new Set(); const d = el('div', 'puces');
    for (const v of liste) { const b = bouton('', v, () => { if (unique) { const etait = choisis.has(v); choisis.clear(); d.querySelectorAll('button').forEach((x) => x.classList.remove('actif')); if (etait) return; } if (choisis.has(v)) { choisis.delete(v); b.classList.remove('actif'); } else { choisis.add(v); b.classList.add('actif'); } }); d.append(b); }
    return { noeud: d, valeur: () => (unique ? [...choisis][0] || '' : [...choisis]), vider: () => { choisis.clear(); d.querySelectorAll('button').forEach((x) => x.classList.remove('actif')); } };
  }
  function champ(tag, label, ph) { const w = el('div'); const l = el('label', 'l', label); const c = el(tag); if (tag === 'input') c.type = 'text'; c.placeholder = ph || ''; c.maxLength = tag === 'input' ? 300 : 4000; w.append(l, c); return { noeud: w, c }; }
  function ajouterEnvoi(m) { const x = lireMem(); x.attente.push(Object.assign({ id: nouvelId(), quand: maintenant(), cree: new Date().toISOString() }, m)); ecrireMem(x); afficher(); vider(); }
  if (inv.ecran) return pageEcran();
  if (inv.public === 'vhss') return pagePublique();

  // --- Écran du PCO : main courante en lecture seule, en grand, relue toutes les 20 s ---
  function pageEcran() {
    document.body.className = 'ecran';
    document.title = 'PCO — ' + (inv.projet || 'Main courante');
    app.textContent = '';
    const tete = el('div', 'tete'); const horloge = el('div', 'horloge');
    tete.append(el('h1', '', 'Main courante — ' + (inv.projet || '')), horloge);
    const outils = el('div', 'outils'); const etatE = el('div'); const listeE = el('div');
    app.append(tete, outils, etatE, listeE);
    let filtre = 'tout';
    const FILTRES = [['tout', 'Tout'], ['important', 'À suivre, incidents, urgences'], ['urgent', 'Urgences']];
    for (const [v, l] of FILTRES) { const b = bouton(v === filtre ? 'actif' : '', l, () => { filtre = v; outils.querySelectorAll('button[data-f]').forEach((x) => x.classList.toggle('actif', x.dataset.f === v)); dessinerE(); }); b.dataset.f = v; outils.append(b); }
    const pe = bouton('', '⛶ Plein écran', () => { if (document.fullscreenElement) document.exitFullscreen(); else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {}); });
    const maj = el('span'); maj.style.marginLeft = 'auto';
    outils.append(pe, maj);
    const vus = new Set(); let premier = true;
    function dessinerE() {
      const mc = inv.mc || { messages: [] };
      const garde = filtre === 'tout' ? () => true : filtre === 'urgent' ? (m) => m.severite === 'urgent' : (m) => m.severite !== 'info' || m.psh === 'a_traiter';
      const l = (mc.messages || []).filter(garde);
      listeE.textContent = '';
      if (!l.length) listeE.append(el('p', 'sous', 'Rien dans la main courante depuis 24 h.'));
      const deuxH = new Date(Date.now() - 2 * 3600 * 1000); const borne = deuxH.getFullYear() + '-' + pad(deuxH.getMonth() + 1) + '-' + pad(deuxH.getDate()) + 'T' + pad(deuxH.getHours()) + ':' + pad(deuxH.getMinutes());
      for (const m of l) {
        const fort = (m.severite === 'urgent' || m.severite === 'incident') && m.quand >= borne;
        const d = el('div', 'ligne' + (fort ? ' fort' : '') + (!premier && !vus.has(m.id) ? ' neuf' : '')); d.style.setProperty('--c', couleur(m.severite));
        const sv = el('div', 'sv', (SEV.find((x) => x[0] === m.severite) || SEV[0])[1]); sv.append(el('small', '', m.service || ''));
        const t = el('div'); const tt = el('div', 't', m.texte); if (m.psh) tt.append(el('span', 'psh', m.psh === 'pris' ? '♿ pris en charge' : '♿ à prendre en charge')); t.append(tt);
        if (m.auteur) t.append(el('div', 'a', m.auteur));
        d.append(el('div', 'h', m.quand.slice(11, 16).replace(':', ' h ')), sv, t);
        listeE.append(d);
      }
      for (const m of mc.messages || []) vus.add(m.id);
      premier = false;
      const r = mc.maj ? new Date(mc.maj) : null;
      maj.textContent = r ? 'Mis à jour par RGtool à ' + pad(r.getHours()) + ':' + pad(r.getMinutes()) + ':' + pad(r.getSeconds()) : '';
      etatE.textContent = ''; etatE.className = '';
      if (!r || Date.now() - r.getTime() > 3 * 60000) { etatE.className = 'vieux'; etatE.textContent = '⚠ Pas de nouvelle publication depuis plus de 3 minutes : RGtool est-il ouvert sur l\'ordinateur de la régie, avec du réseau ?'; }
      if (!ouverte) { etatE.className = 'vieux'; etatE.textContent = 'Ce lien est clos : demande un nouveau lien à la régie.'; }
    }
    const tic = () => { const d = new Date(); horloge.textContent = pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()); };
    tic(); setInterval(tic, 1000);
    dessinerE();
    setInterval(async () => { try { const x = await lireInvitation(); if (x.invalide) return; if (x.inv) { inv = x.inv; ouverte = x.ouverte; dessinerE(); } } catch (e) { maj.textContent = 'Pas de réseau : nouvel essai…'; } }, 20000);
    setInterval(dessinerE, 60000);
  }

  // --- Page publique (affiche avec QR code) : alerter l'équipe, signaler une violence sexiste ou sexuelle ---
  function pagePublique() {
    document.body.className = 'public';
    document.title = 'Signaler — ' + (inv.projet || '');
    app.textContent = '';
    app.append(el('h1', '', 'Violences sexistes et sexuelles'), el('p', 'sous', (inv.projet || '') + ' — tu peux prévenir l\'équipe, en sécurité et sans donner ton nom.'));
    const urg = el('div', 'urgence');
    for (const n of ['17', '112', '15']) { const a = el('a', '', '📞 ' + n); a.href = 'tel:' + n; urg.append(a); }
    const sms = el('a', '', '✉ 114'); sms.href = 'sms:114'; urg.append(sms);
    app.append(el('p', 'discret', 'Danger immédiat : appelle le 17 ou le 112 (114 par SMS si tu ne peux pas parler).'), urg);
    if (inv.refuge) app.append(el('div', 'refuge', '🛟 Lieu sûr sur place : ' + inv.refuge + '. Tu peux aussi aller vers n\'importe quel membre de l\'équipe ou de la sécurité.'));

    if (!ouverte) { app.append(el('div', 'etat ko', 'Cette page n\'accepte plus de messages (événement terminé). En cas de besoin, appelle le 3919 (gratuit, anonyme) ou le 17.')); }
    else {
      // Alerte : l'équipe vient
      const b1 = el('div', 'bloc'); b1.append(el('h2', '', '🚨 J\'ai besoin d\'aide maintenant'), el('p', 'discret', 'Pour toi ou pour quelqu\'un d\'autre : l\'équipe est prévenue tout de suite et vient sur place.'));
      const li = el('input'); li.type = 'text'; li.maxLength = 300; li.placeholder = 'Où es-tu ? (ex. : près du bar, toilettes côté parc)';
      const ba = bouton('envoyer', 'Prévenir l\'équipe', () => { if (!li.value.trim()) { li.focus(); li.placeholder = 'Indique où tu es, même approximativement'; return; } ajouterEnvoi({ type: 'alerte', lieu: li.value.trim() }); li.value = ''; ba.textContent = '✓ Équipe prévenue — reste dans un endroit fréquenté'; ba.disabled = true; setTimeout(() => { ba.textContent = 'Prévenir l\'équipe'; ba.disabled = false; }, 60000); });
      b1.append(li, ba); app.append(b1);
      // Signalement
      const b2 = el('div', 'bloc'); b2.append(el('h2', '', '🛡 Signaler ce qui s\'est passé'), el('p', 'discret', 'Même après coup, même sans être sûr·e. Anonyme sauf si tu laisses un contact. Lu seulement par l\'équipe organisatrice.'));
      const f = el('div'); b2.append(f); app.append(b2);
      f.append(el('label', 'l', 'Tu es'));
      const role = puces(['La personne concernée', 'Témoin'], true); f.append(role.noeud);
      const lieu = champ('input', 'Où ?', 'Lieu précis');
      f.append(lieu.noeud, el('label', 'l', 'Ce qui s\'est passé'));
      const natures = puces(inv.natures || []); f.append(natures.noeud);
      const desc = champ('textarea', 'Description de la personne mise en cause (facultatif)', 'Tenue, signes distinctifs, où elle est allée'); desc.c.style.minHeight = '70px'; f.append(desc.noeud);
      const recit = champ('textarea', 'Raconte (facultatif)', 'Avec tes mots'); f.append(recit.noeud);
      const contact = champ('input', 'Pour être recontacté·e (facultatif)', 'Téléphone ou e-mail'); contact.c.maxLength = 200; f.append(contact.noeud);
      const res = el('div');
      f.append(bouton('envoyer', 'Envoyer le signalement', () => {
        const r = role.valeur();
        const m = { type: 'vhss', role: r === 'Témoin' ? 'temoin' : r ? 'victime' : '', lieu: lieu.c.value.trim(), natures: natures.valeur(), description: desc.c.value.trim(), texte: recit.c.value.trim(), contact: contact.c.value.trim() };
        if (!m.texte && !m.natures.length) { res.className = 'etat ko'; res.textContent = 'Choisis au moins ce qui s\'est passé, ou raconte en quelques mots.'; return; }
        ajouterEnvoi(m);
        f.textContent = ''; f.append(el('div', 'etat ok', 'Merci. Ton signalement part à l\'équipe organisatrice (dès qu\'il y a du réseau). Il n\'est pas gardé lisible sur ce téléphone.'));
      }), res);
    }
    const nu = el('div', 'bloc numeros'); nu.append(el('h2', '', 'Écoute et aide, gratuites'));
    for (const x of inv.numeros || []) { const a = el('a'); a.href = 'tel:' + x.n.replace(/[^+\d]/g, ''); a.append(el('b', '', x.n), el('span', '', x.l)); nu.append(a); }
    etat = el('div'); liste = el('div');
    app.append(nu, liste, el('p', 'muted', 'Chiffré de bout en bout : le serveur ne lit rien. Cette page ne remplace pas une plainte. Réalisé avec RGtool.'));
    app.insertBefore(etat, liste);
    afficher = afficherPublic;
    afficherPublic();
    vider();
    setInterval(vider, 15000);
    window.addEventListener('online', vider);
  }
  // Page publique : seulement l'état des envois, rien de lisible
  function afficherPublic() { const m = lireMem(); liste.textContent = ''; if (m.attente.length) { etat.className = 'etat att'; etat.textContent = m.attente.length + ' envoi(s) en attente de réseau : garde la page ouverte.'; } }

  app.textContent = '';
  document.title = 'Main courante — ' + (inv.projet || '');
  app.append(el('h1', '', inv.projet || 'Main courante'));
  app.append(el('p', 'sous', (inv.nom || '') + (inv.profil ? ' · ' + inv.profil : '')));
  const bandeau = el('div', 'csg cache');
  app.append(bandeau);
  var etat = el('div'); // var : la page publique les crée aussi (avant cette ligne)
  var liste = el('div');
  const avecProcedures = !!(inv.arbre && inv.besoinsPsh);
  const pages = {};
  const nav = el('div', 'onglets');
  const memoireOnglet = 'rg-mc-onglet-' + id;
  const bas = el('div');
  function montrer(n) { for (const p in pages) { pages[p].classList.toggle('cache', p !== n); } bas.classList.toggle('cache', n === 'planning'); nav.querySelectorAll('button').forEach((b) => b.classList.toggle('actif', b.dataset.p === n)); try { localStorage.setItem(memoireOnglet, n); } catch (e) {} window.scrollTo(0, 0); }
  const ONGLETS = [['mc', '📝 Main courante'], ['planning', '📅 Planning'], ['psh', '♿ PSH'], ['vhss', '🛡 VHSS']];
  const visibles = ONGLETS.filter(([p]) => p === 'mc' || (p === 'planning' ? !!inv.planning : avecProcedures));
  if (visibles.length > 1) { for (const [p, l] of visibles) { const b = bouton(p === 'vhss' ? 'vhss' : '', l, () => montrer(p)); b.dataset.p = p; nav.append(b); } app.append(nav); }
  for (const [p] of ONGLETS) { pages[p] = el('div'); app.append(pages[p]); }
  if (horsReseau) pages.mc.before(el('div', 'etat att', 'Pas de réseau : page et planning tels que reçus la dernière fois.'));

  // --- Planning (lecture seule) : journées à venir, horaires de la personne en évidence ---
  const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  const hm = (iso) => iso.slice(11, 13).replace(/^0/, '') + ' h ' + iso.slice(14, 16);
  const horaire = (d, f) => hm(d) + ' – ' + (f.slice(11, 16) === '00:00' && f.slice(0, 10) > d.slice(0, 10) ? 'minuit' : hm(f) + (f.slice(0, 10) > d.slice(0, 10) ? ' (+1)' : ''));
  const nomJour = (j) => { const d = new Date(j + 'T12:00'); return JOURS[d.getDay()] + ' ' + d.getDate() + ' ' + MOIS[d.getMonth()]; };
  function dessinerPlanning() {
    const z = pages.planning; z.textContent = '';
    const pl = inv.planning; if (!pl) return;
    const auj = maintenant().slice(0, 10), now = maintenant();
    const jours = (pl.jours || []).filter((j) => j.jour >= auj);
    if (!jours.length) z.append(el('p', 'sous', 'Aucun événement à venir dans le planning pour l\'instant.'));
    for (const j of jours) {
      const h = el('h3', 'jour'); if (j.jour === auj) h.append(el('span', 'auj', 'Aujourd\'hui · ')); h.append(document.createTextNode(nomJour(j.jour))); z.append(h);
      const miens = j.evts.filter((e) => e.moi);
      if (miens.length) { const d = miens.map((e) => e.debut).sort()[0], f = miens.map((e) => e.fin).sort().at(-1); z.append(el('div', 'mesh', '★ Tes horaires : ' + horaire(d, f))); }
      for (const e of j.evts) {
        const c = el('div', 'evt' + (e.moi ? ' moi' : '') + (e.fin < now ? ' passe' : '')); c.style.setProperty('--c', /^#[0-9a-fA-F]{6}$/.test(e.couleur || '') ? e.couleur : '#7a8793');
        const l1 = el('div'); l1.append(el('span', 'hh', horaire(e.debut, e.fin) + '  '), el('span', 'ti', e.titre || e.type)); if (e.moi) l1.append(el('span', 'toi', 'toi'));
        c.append(l1);
        if (e.lieu) c.append(el('div', 'li', '📍 ' + e.lieu));
        if (e.notes) c.append(el('div', 'no', e.notes));
        z.append(c);
      }
    }
    if (pl.tronque) z.append(el('p', 'muted', 'Planning raccourci : la suite sera visible plus tard.'));
    const m = pl.maj ? new Date(pl.maj) : null;
    z.append(el('p', 'muted', (m ? 'Mis à jour le ' + m.getDate() + ' ' + MOIS[m.getMonth()] + ' à ' + pad(m.getHours()) + ' h ' + pad(m.getMinutes()) + '. ' : '') + 'Le planning peut changer : il se met à jour tout seul quand la page est ouverte avec du réseau.'));
  }
  // Nouvelle version du lien (planning modifié par la régie) : relue toutes les 2 min et au retour sur la page
  async function actualiserInvitation() {
    try { const x = await lireInvitation(); if (x.inv && x.inv.planning) { inv.planning = x.inv.planning; dessinerPlanning(); } } catch (e) {}
  }
  if (inv.planning) { dessinerPlanning(); setInterval(actualiserInvitation, 120000); document.addEventListener('visibilitychange', () => { if (!document.hidden) actualiserInvitation(); }); }

  if (!ouverte) {
    pages.mc.append(el('div', 'etat ko', 'Ce lien est clos : il n\'accepte plus de messages. Pour une urgence, appelle directement la régie.'));
  } else {
    // --- Main courante ---
    let sev = 'info';
    const sevs = el('div', 'sev');
    for (const [v, l, c] of SEV) { const b = bouton(v === sev ? 'actif' : '', l, () => { sev = v; sevs.querySelectorAll('button').forEach((x) => x.classList.remove('actif')); b.classList.add('actif'); }); b.style.setProperty('--c', c); sevs.append(b); }
    const texte = el('textarea'); texte.maxLength = 4000; texte.placeholder = 'Ce qui se passe, où, qui est concerné…';
    const env = bouton('envoyer', 'Envoyer à la régie', () => {
      const t = texte.value.trim(); if (!t) return;
      ajouterEnvoi({ type: 'mc', severite: sev, texte: t });
      texte.value = ''; env.disabled = true; sev = 'info'; sevs.querySelectorAll('button').forEach((x, i) => x.classList.toggle('actif', i === 0));
    });
    env.disabled = true; texte.oninput = () => { env.disabled = !texte.value.trim(); };
    pages.mc.append(sevs, texte, env);
  }
  if (avecProcedures && ouverte) {
    // --- PSH ---
    const cons = el('details', 'conseils'); cons.append(el('summary', '', 'Bonnes pratiques d\'accueil')); const ul = el('ul'); for (const c of inv.conseilsPsh || []) ul.append(el('li', '', c)); cons.append(ul);
    pages.psh.append(cons, el('label', 'l', 'Besoins de la personne'));
    const besoins = puces(inv.besoinsPsh);
    const lieu = champ('input', 'Où est-elle ? (placement, accès, rang)', 'Ex. : balcon rang B, entrée côté parc');
    const precis = champ('textarea', 'Précisions (facultatif)', 'Ex. : arrive à 20 h avec un accompagnant, a besoin d\'aide pour monter');
    const envP = bouton('envoyer', 'Envoyer le besoin à la régie', () => {
      const b = besoins.valeur(); const t = precis.c.value.trim();
      if (!b.length && !t) { envP.textContent = 'Choisis au moins un besoin'; setTimeout(() => { envP.textContent = 'Envoyer le besoin à la régie'; }, 2500); return; }
      ajouterEnvoi({ type: 'psh', besoins: b, lieu: lieu.c.value.trim(), texte: t });
      besoins.vider(); lieu.c.value = ''; precis.c.value = ''; window.scrollTo(0, document.body.scrollHeight);
    });
    pages.psh.append(besoins.noeud, lieu.noeud, precis.noeud, envP);
    // --- VHSS : arbre de décision ---
    const urg = el('div', 'urgence');
    for (const n of ['17', '112', '15']) { const a = el('a', '', '📞 ' + n); a.href = 'tel:' + n; urg.append(a); }
    const zone = el('div');
    pages.vhss.append(urg, zone);
    const pile = [];
    let courant = inv.arbre.debut;
    function aller(n) { pile.push(courant); courant = n; dessiner(); window.scrollTo(0, 0); }
    function dessiner() {
      zone.textContent = '';
      const n = inv.arbre.noeuds[courant]; if (!n) return;
      const navb = el('div', 'nav');
      navb.append(pile.length ? bouton('', '‹ Retour', () => { courant = pile.pop(); dessiner(); }) : el('span'), courant !== inv.arbre.debut ? bouton('', 'Recommencer', () => { pile.length = 0; courant = inv.arbre.debut; dessiner(); }) : el('span'));
      zone.append(navb);
      const c = el('div', 'carte');
      if (n.titre) c.append(el('h3', '', n.titre));
      if (n.q) c.append(el('p', 'q', n.q));
      if (n.etapes && n.etapes.length) { const ol = el('ol'); for (const e of n.etapes) ol.append(el('li', '', e)); c.append(ol); }
      const actions = n.actions || [];
      if (actions.includes('alerte')) {
        const a = el('div', 'alerte'); const li = el('input'); li.type = 'text'; li.placeholder = 'Où ? (ex. : bar, devant la scène)'; li.maxLength = 300;
        const ba = bouton('', '🚨 Alerter la régie', () => { ajouterEnvoi({ type: 'alerte', lieu: li.value.trim() }); li.value = ''; ba.textContent = '✓ Alerte envoyée : continue la procédure'; });
        a.append(el('div', '', 'Prévenir la régie tout de suite, sans détail :'), li, ba);
        c.append(a);
      }
      if (actions.includes('numeros')) {
        const nu = el('div', 'numeros'); nu.append(el('h3', '', 'Numéros utiles'));
        const tous = (inv.referentTel ? [{ n: inv.referentTel, l: 'Référent·e VHSS' }] : []).concat(inv.numeros || []);
        for (const x of tous) { const a = el('a'); a.href = 'tel:' + x.n.replace(/[^+\d]/g, ''); a.append(el('b', '', x.n), el('span', '', x.l)); nu.append(a); }
        c.append(nu);
      }
      if (actions.includes('tracer')) c.append(formulaireVhss());
      if ((n.choix || []).length) { const ch = el('div', 'choix'); for (const x of n.choix) ch.append(bouton(x.fort ? (x.vers === 'urgence' ? 'danger' : 'fort') : '', x.l, () => aller(x.vers))); c.append(ch); }
      zone.append(c);
    }
    function formulaireVhss() {
      const f = el('div');
      const lieu = champ('input', 'Où ?', 'Lieu précis');
      f.append(lieu.noeud, el('label', 'l', 'Nature des faits'));
      const natures = puces(inv.natures || []); f.append(natures.noeud);
      const dang = el('label', 'l'); const cd = el('input'); cd.type = 'checkbox'; dang.append(cd, document.createTextNode(' Il y a eu un danger immédiat')); f.append(dang);
      f.append(el('label', 'l', 'Personne concernée'));
      const concerne = puces(inv.personnes || [], true); f.append(concerne.noeud);
      f.append(el('label', 'l', 'Personne mise en cause'));
      const mec = puces(inv.personnes || [], true); f.append(mec.noeud);
      const desc = champ('textarea', 'Description de la personne mise en cause', 'Tenue, signes distinctifs, où elle est allée — pas de nom sans accord'); desc.c.style.minHeight = '70px'; f.append(desc.noeud);
      f.append(el('label', 'l', 'Ce qui a été fait'));
      const act = puces(inv.actionsVhss || []); f.append(act.noeud);
      const souh = champ('textarea', 'Ce que souhaite la personne concernée', 'Être raccompagnée, porter plainte, ne rien faire pour l\'instant…'); souh.c.style.minHeight = '60px'; f.append(souh.noeud);
      const recit = champ('textarea', 'Les faits', 'Les faits seulement, avec ses mots ou les tiens');
      f.append(recit.noeud);
      const res = el('div');
      f.append(bouton('envoyer', 'Envoyer le signalement (confidentiel)', () => {
        const m = { type: 'vhss', lieu: lieu.c.value.trim(), natures: natures.valeur(), danger: cd.checked, concerne: concerne.valeur(), misEnCause: mec.valeur(), description: desc.c.value.trim(), actions: act.valeur(), souhaits: souh.c.value.trim(), texte: recit.c.value.trim() };
        if (!m.texte && !m.natures.length) { res.className = 'etat ko'; res.textContent = 'Indique au moins la nature des faits ou ce qui s\'est passé.'; return; }
        ajouterEnvoi(m);
        f.textContent = ''; f.append(el('div', 'etat ok', 'Signalement transmis à la régie (il part dès qu\'il y a du réseau). Merci. Il n\'est pas gardé lisible sur ce téléphone.'));
      }), res);
      return f;
    }
    dessiner();
  }
  bas.append(etat, el('h2', '', 'Mes envois'), liste);
  app.append(bas);
  bas.append(el('p', 'muted', 'Tu peux écrire à la régie, pas lire la main courante. Hors réseau, tes envois attendent ici et partent tout seuls dès que la connexion revient (garde la page ouverte). Chiffré de bout en bout : le serveur ne lit rien. Réalisé avec RGtool.'));
  // Ce qui reste visible sur le téléphone : un signalement VHSS n'y est plus lisible une fois envoyé
  function resume(x) { return (x.type === 'psh' ? { severite: 'suivre', texte: '♿ ' + ((x.besoins || []).join(', ') || 'Besoin PSH') + (x.lieu ? ' — ' + x.lieu : '') } : x.type === 'alerte' ? { severite: 'urgent', texte: '🚨 Alerte VHSS' + (x.lieu ? ' — ' + x.lieu : '') } : x.type === 'vhss' ? { severite: 'incident', texte: '🛡 Signalement VHSS' } : { severite: x.severite, texte: x.texte }); } // déclaration : aussi utilisée par la page publique
  function afficher() {
    const m = lireMem();
    liste.textContent = '';
    const tous = m.attente.map((x) => Object.assign({ enAttente: true }, x)).concat(m.envoyes).sort((a, b) => b.cree.localeCompare(a.cree));
    if (!tous.some((y) => y.type !== 'vu')) liste.append(el('p', 'sous', 'Rien d\'envoyé depuis ce téléphone.'));
    for (const x of tous.filter((y) => y.type !== 'vu').slice(0, 50)) {
      const r = x.enAttente ? resume(x) : x;
      const d = el('div', 'msg'); d.style.setProperty('--c', couleur(r.severite));
      d.append(el('span', 'h', x.quand.slice(11, 16).replace(':', ' h ')), el('span', 't', r.texte), el('div', 's', x.enAttente ? '⏳ en attente de réseau' : '✓ reçu par le serveur'));
      liste.append(d);
    }
    if (m.attente.length) { etat.className = 'etat att'; etat.textContent = m.attente.length + ' envoi(s) en attente…'; }
  }
  var enCours = false;
  async function vider() {
    if (enCours || !ouverte) return;
    enCours = true;
    try {
      for (;;) {
        const m = lireMem();
        const x = m.attente[0];
        if (!x) break;
        const r = await fetch(base + '&op=ecrire', { method: 'POST', body: await chiffrer(x) });
        if (r.status === 410 || r.status === 404) { ouverte = false; etat.className = 'etat ko'; etat.textContent = 'Ce lien est clos : envoi impossible. Appelle directement la régie.'; return; }
        if (!r.ok) throw new Error('Erreur ' + r.status);
        const n = lireMem();
        n.attente = n.attente.filter((y) => y.id !== x.id);
        if (x.type !== 'vu') {
          n.envoyes = [Object.assign({ id: x.id, quand: x.quand, cree: x.cree, type: x.type || 'mc' }, resume(x))].concat(n.envoyes).slice(0, 50);
          etat.className = 'etat ok'; etat.textContent = inv.public ? '✓ Envoyé à l\'équipe.' : '✓ Envoyé à la régie.';
        }
        ecrireMem(n);
      }
    } catch (e) {
      etat.className = 'etat att'; etat.textContent = 'Pas de réseau pour l\'instant : nouvel essai automatique.';
    } finally { enCours = false; afficher(); }
  }
  // --- Consignes de la régie : bandeau bleu jusqu'à « Vu » (accusé envoyé à la régie), historique dans l'onglet Main courante ---
  const memoireCsg = 'rg-mc-csg-' + id, memoireVues = 'rg-mc-vues-' + id;
  const lireVues = () => { try { return JSON.parse(localStorage.getItem(memoireVues)) || []; } catch (e) { return []; } };
  let consignes = [];
  const connues = new Set();
  const histo = el('details', 'histo cache');
  pages.mc.prepend(histo);
  async function dechiffrerConsignes(l) {
    const out = [];
    for (const nom in l || {}) { try { const c = await dechiffrer(l[nom]); if (c && typeof c.id === 'string' && typeof c.texte === 'string') out.push(c); } catch (e) {} }
    return out.sort((a, b) => b.quand.localeCompare(a.quand));
  }
  function dessinerConsignes() {
    const vues = new Set(lireVues());
    const nonVues = consignes.filter((c) => !vues.has(c.id));
    bandeau.textContent = '';
    bandeau.classList.toggle('cache', !nonVues.length);
    for (const c of nonVues.slice(0, 3)) { const d = el('div', 'l'); d.append(el('b', '', '📣 Consigne de la régie · ' + hm(c.quand) + (c.de ? ' · ' + c.de : '')), document.createTextNode(c.texte)); bandeau.append(d); }
    if (nonVues.length > 3) bandeau.append(el('div', '', '+ ' + (nonVues.length - 3) + ' autre(s) consigne(s)'));
    if (nonVues.length) bandeau.append(bouton('', 'Vu ✓', () => {
      const ids = nonVues.map((c) => c.id);
      try { localStorage.setItem(memoireVues, JSON.stringify(ids.concat(lireVues()).slice(0, 300))); } catch (e) {}
      if (ouverte) ajouterEnvoi({ type: 'vu', ids });
      dessinerConsignes();
    }));
    histo.textContent = '';
    histo.classList.toggle('cache', !consignes.length);
    histo.append(el('summary', '', '📣 Consignes de la régie (' + consignes.length + ')'));
    for (const c of consignes) { const d = el('div', 'c'); d.append(el('b', '', nomJour(c.quand.slice(0, 10)) + ' · ' + hm(c.quand) + (vues.has(c.id) ? ' · ✓ vu' : '')), document.createTextNode(c.texte)); histo.append(d); }
  }
  async function lireConsignes() {
    let l = null;
    try {
      const r = await fetch(base + '&op=consignes', { cache: 'no-store' });
      if (!r.ok) throw new Error('Erreur ' + r.status);
      l = (await r.json()).consignes || {};
      try { localStorage.setItem(memoireCsg, JSON.stringify(l)); } catch (e) {}
    } catch (e) {
      if (consignes.length) return;
      try { l = JSON.parse(localStorage.getItem(memoireCsg)); } catch (e2) {}
    }
    if (!l) return;
    consignes = await dechiffrerConsignes(l);
    const vues = new Set(lireVues());
    const neuves = consignes.filter((c) => !connues.has(c.id) && !vues.has(c.id));
    const premiere = !connues.size;
    for (const c of consignes) connues.add(c.id);
    dessinerConsignes();
    if (neuves.length && !premiere) { try { navigator.vibrate && navigator.vibrate([250, 120, 250]); } catch (e) {} window.scrollTo(0, 0); }
  }
  lireConsignes();
  setInterval(() => { if (!document.hidden) lireConsignes(); }, 30000);
  window.addEventListener('online', lireConsignes);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) lireConsignes(); });
  if (visibles.length > 1) { let o = 'mc'; try { o = localStorage.getItem(memoireOnglet) || 'mc'; } catch (e) {} montrer(visibles.some(([p]) => p === o) ? o : 'mc'); }
  afficher(); vider();
  setInterval(vider, 15000);
  window.addEventListener('online', vider);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) vider(); });
})();
</script></body></html>
HTML;

// =====================================================================
// 1. Lien d'invitation (?i=CODE) : page de téléchargement, zip, inscription
// =====================================================================
if (isset($_GET['i'])) {
  $code = (string)$_GET['i'];
  $invites = lireJson($fichierInvites, []);
  $id = null;
  if (preg_match('/^[A-Za-z0-9_-]{16,64}$/', $code)) {
    $hc = hash('sha256', 'rg-invite:' . $code);
    foreach ($invites as $k => $x) if (hash_equals($x['code'] ?? '', $hc)) { $id = $k; break; }
  }
  $op = $_GET['op'] ?? '';
  $json = $op !== '';
  if ($id === null) refus($json);
  if (is_file($fichierEchecs)) @unlink($fichierEchecs);
  $inv = $invites[$id];
  if (!empty($inv['revoque'])) {
    if ($json) reponse(410, ['erreur' => 'Accès retiré par la personne qui vous a invité·e']);
    page(410, 'Accès retiré', '<p>Cet accès a été retiré. Pour toute question, contactez la personne qui vous a invité·e.</p>');
  }
  $paquet = infosPaquet();

  // Inscription du RG de l'invité·e : il envoie le haché de son propre jeton (sa clé reste chez lui)
  if ($op === 'inscrire') {
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') reponse(405, ['erreur' => 'Méthode refusée']);
    $d = json_decode(file_get_contents('php://input', false, null, 0, 4096), true) ?: [];
    if (!preg_match('/^[a-f0-9]{64}$/', $d['jeton'] ?? '')) reponse(400, ['erreur' => 'Jeton invalide']);
    $invites[$id]['jeton'] = $d['jeton'];
    $invites[$id]['inscrit'] = gmdate('c');
    ecrireJson($fichierInvites, $invites);
    if (!is_dir("$dir/boites/$id")) @mkdir("$dir/boites/$id", 0700);
    reponse(200, ['ok' => true, 'nom' => $inv['nom'] ?? '', 'paquet' => $paquet]);
  }
  if ($op === 'version') reponse(200, ['paquet' => $paquet]);

  // Téléchargement du zip
  $dl = $_GET['dl'] ?? '';
  if ($dl !== '') {
    if (!in_array($dl, ['mac', 'windows'], true) || !is_file("$dir/paquets/RG-$dl.zip")) page(404, 'Introuvable', '<p>Cette version n\'est pas disponible.</p>');
    $invites[$id]['telechargements'][] = ['le' => gmdate('c'), 'os' => $dl, 'version' => $paquet['version'] ?? ''];
    $invites[$id]['telechargements'] = array_slice($invites[$id]['telechargements'], -20);
    ecrireJson($fichierInvites, $invites);
    $nomZip = 'RG-' . preg_replace('/[^0-9.]/', '', $paquet['version'] ?? '') . '-' . $dl . '.zip';
    // Zip personnalisé : RG/invitation.txt (lien de cette invitation), repris par RG au premier lancement
    $zip = "$dir/paquets/RG-$dl.zip";
    $tmp = '';
    if (class_exists('ZipArchive')) {
      $schema = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https' ? 'https' : 'http';
      $tmp = "$dir/paquets/.perso-" . bin2hex(random_bytes(6)) . '.zip';
      $za = new ZipArchive();
      if (@copy($zip, $tmp) && $za->open($tmp) === true) {
        $za->addFromString('RG/invitation.txt', $schema . '://' . $_SERVER['HTTP_HOST'] . rtrim(dirname($_SERVER['SCRIPT_NAME']), '/\\') . '/?i=' . $code . "\n");
        if ($za->close()) $zip = $tmp;
      }
    }
    header('Content-Type: application/zip');
    header('Content-Length: ' . filesize($zip));
    header('Content-Disposition: attachment; filename="' . $nomZip . '"');
    readfile($zip);
    if ($tmp !== '') @unlink($tmp);
    exit;
  }

  // Page de téléchargement
  $schema = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https' ? 'https' : 'http';
  $chemin = rtrim(dirname($_SERVER['SCRIPT_NAME']), '/\\');
  $lien = $schema . '://' . $_SERVER['HTTP_HOST'] . $chemin . '/?i=' . $code;
  $base = h($chemin . '/?i=' . $code);
  $corps = '<p class="sous">Régie générale : planning, équipe, feuilles de route, Jour J… — invitation pour <b>' . h($inv['nom'] ?? '') . '</b>' . (!empty($inv['de']) ? ', de la part de ' . h($inv['de']) : '') . '</p>';
  if (!$paquet || !$paquet['systemes']) {
    $corps .= '<p>Aucune version n\'est encore disponible au téléchargement : revenez un peu plus tard.</p>';
  } else {
    $corps .= '<p>Version <b>' . h($paquet['version']) . '</b>' . (!empty($paquet['le']) ? ' (' . h(substr($paquet['le'], 0, 10)) . ')' : '') . '</p><div class="boutons">';
    if (isset($paquet['systemes']['mac'])) $corps .= '<a class="bouton" href="' . $base . '&amp;dl=mac">Télécharger pour Mac</a>';
    if (isset($paquet['systemes']['windows'])) $corps .= '<a class="bouton second" href="' . $base . '&amp;dl=windows">Télécharger pour Windows</a>';
    $corps .= '</div>';
    $corps .= '<p class="avert"><b>Chrome ou Edge indique « téléchargement suspect » ?</b> C\'est normal pour un programme qui vient de sortir, que Google ne connaît pas encore. Ouvrez les téléchargements (icône ⬇ en haut à droite, ou ⋮ → Téléchargements) et choisissez <b>Conserver</b> / <b>Télécharger le fichier suspect</b>. Sur Mac, Safari ne bloque pas.</p>';
    if (!empty($paquet['notes'])) $corps .= '<p class="muted">Nouveautés : ' . nl2br(h($paquet['notes'])) . '</p>';
  }
  $corps .= '<h2>Installer</h2><ol>'
    . '<li>Ouvrez le zip téléchargé : il contient un dossier <b>RG</b>. Placez-le où vous voulez (clé USB en exFAT, Documents…). Vos données seront créées dans ce dossier, sur votre ordinateur : rien n\'est envoyé ailleurs.</li>'
    . '<li><b>Mac</b> : double-cliquez sur <code>Lancer RG.command</code>. La première fois, macOS refuse d\'ouvrir un programme non signé : ouvrez <i>Réglages Système → Confidentialité et sécurité</i>, descendez jusqu\'à « Lancer RG.command » et cliquez sur <b>Ouvrir quand même</b> (ou clic droit sur le fichier → Ouvrir).</li>'
    . '<li><b>Windows</b> : double-cliquez sur <code>Lancer RG (Windows).bat</code>. Si Windows affiche « Windows a protégé votre ordinateur », cliquez sur <b>Informations complémentaires → Exécuter quand même</b>.</li>'
    . '<li>RG s\'ouvre dans votre navigateur. Au premier lancement, renseignez votre nom : votre lien d\'invitation est <b>déjà dans le téléchargement</b> (sinon, collez celui-ci) ; il active la synchronisation avec votre téléphone et vous prévient des nouvelles versions.</li></ol>'
    . '<div class="lien">' . h($lien) . '</div>'
    . '<p class="muted">Ce lien est personnel : ne le transmettez pas. Pour essayer sans vos données, « Lancer RG (démo) » ouvre un jeu de données fictif. Le guide d\'utilisation est dans le dossier RG.</p>';
  page(200, 'RGtool — régie générale', $corps);
}

// =====================================================================
// 1 bis. Demande de disponibilité (?d=ID) : page de réponse de l'intermittent·e
// Le contenu est chiffré par RG avec la clé placée après # dans le lien (jamais envoyée au serveur) ;
// la page le déchiffre dans le navigateur et chiffre la réponse de la même façon.
// =====================================================================
if (isset($_GET['d'])) {
  $id = (string)$_GET['d'];
  $op = $_GET['op'] ?? '';
  $json = $op !== '';
  $dd = preg_match('/^[A-Za-z0-9_-]{20,64}$/', $id) ? "$dir/dispos/" . hash('sha256', 'rg-dispo:' . $id) : '';
  if ($dd === '' || !is_file("$dd/demande.rg")) refus($json);
  if (is_file($fichierEchecs)) @unlink($fichierEchecs);
  $meta = lireJson("$dd/meta.json", []);
  if ($op === 'lire') {
    reponse(200, ['demande' => file_get_contents("$dd/demande.rg"), 'reponse' => is_file("$dd/reponse.rg") ? file_get_contents("$dd/reponse.rg") : null,
      'ouverte' => ($meta['expire'] ?? 0) >= time()]);
  }
  if ($op === 'repondre') {
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') reponse(405, ['erreur' => 'Méthode refusée']);
    if (($meta['expire'] ?? 0) < time()) reponse(410, ['erreur' => 'Cette demande est close : contacte directement la personne qui te l\'a envoyée']);
    // Réponse définitive : une fois envoyée, elle ne se modifie plus (changement : contacter la personne)
    if (is_file("$dd/reponse.rg")) reponse(409, ['erreur' => 'Ta réponse a déjà été envoyée : pour un changement, contacte directement la personne qui t\'a écrit']);
    $corps = file_get_contents('php://input', false, null, 0, MAX_REPONSE + 1);
    if ($corps === false || strlen($corps) > MAX_REPONSE) reponse(413, ['erreur' => 'Réponse trop longue']);
    if (strncmp($corps, 'rg1:', 4) !== 0) reponse(400, ['erreur' => 'Contenu non chiffré refusé']);
    $tmp = "$dd/reponse.tmp" . bin2hex(random_bytes(4));
    if (file_put_contents($tmp, $corps, LOCK_EX) === false || !rename($tmp, "$dd/reponse.rg")) { @unlink($tmp); reponse(500, ['erreur' => 'Écriture impossible']); }
    $rev = bin2hex(random_bytes(6));
    file_put_contents("$dd/reponse.rev", $rev, LOCK_EX);
    reponse(200, ['ok' => true, 'rev' => $rev]);
  }
  if ($json) reponse(400, ['erreur' => 'Opération inconnue']);
  $nonce = base64_encode(random_bytes(16));
  http_response_code(200);
  header('Content-Type: text/html; charset=utf-8');
  header("Content-Security-Policy: default-src 'none'; script-src 'nonce-$nonce'; style-src 'unsafe-inline'; connect-src 'self'; img-src data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
  echo str_replace('@@NONCE@@', $nonce, PAGE_DISPO);
  exit;
}

// =====================================================================
// 1 ter. Saisie de la main courante (?m=ID) : page, lecture du lien (chiffré), envoi d'un message
// Écriture seule : un·e invité·e ne peut pas lire les messages (ni les siens une fois relevés).
// =====================================================================
if (isset($_GET['m'])) {
  $id = (string)$_GET['m'];
  $op = $_GET['op'] ?? '';
  $json = $op !== '';
  $dm = preg_match('/^[A-Za-z0-9]{20,64}$/', $id) ? "$dir/mc/" . hash('sha256', 'rg-mc:' . $id) : '';
  if ($dm === '' || !is_file("$dm/invitation.rg")) refus($json);
  if (is_file($fichierEchecs)) @unlink($fichierEchecs);
  $meta = lireJson("$dm/meta.json", []);
  $ouverte = ($meta['expire'] ?? 0) >= time();
  if ($op === 'lire') reponse(200, ['invitation' => file_get_contents("$dm/invitation.rg"), 'ouverte' => $ouverte]);
  // Consignes de la régie (lecture seule, les 50 plus récentes)
  if ($op === 'consignes') {
    $l = [];
    foreach (array_slice(glob("$dm/c-*.rg") ?: [], -50) as $c) $l[basename($c, '.rg')] = file_get_contents($c);
    reponse(200, ['consignes' => $l, 'ouverte' => $ouverte]);
  }
  if ($op === 'ecrire') {
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') reponse(405, ['erreur' => 'Méthode refusée']);
    if (!$ouverte) reponse(410, ['erreur' => 'Ce lien est clos']);
    $corps = file_get_contents('php://input', false, null, 0, MAX_MC_MESSAGE + 1);
    if ($corps === false || strlen($corps) > MAX_MC_MESSAGE) reponse(413, ['erreur' => 'Message trop long']);
    if (strncmp($corps, 'rg1:', 4) !== 0) reponse(400, ['erreur' => 'Contenu non chiffré refusé']);
    $public = !empty($meta['public']);
    if (count(glob("$dm/e-*.rg") ?: []) >= ($public ? MAX_PUBLIC_ATTENTE : MAX_MC_ATTENTE)) reponse(507, ['erreur' => 'Trop de messages en attente : la régie doit ouvrir RGtool']);
    // Page publique (QR code d'une affiche) : envois limités par adresse, adresse gardée seulement sous forme hachée et 1 h
    if ($public) {
      $fip = "$dm/ip-" . hash('sha256', 'rg-ip:' . $ip . ':' . $id) . '.json';
      $t = array_values(array_filter((array)lireJson($fip, []), function ($x) { return is_int($x) && $x > time() - 3600; }));
      if (count($t) >= MAX_PUBLIC_IP) reponse(429, ['erreur' => 'Trop d\'envois depuis cette connexion : réessaie dans une heure, ou appelle le 17 en cas de danger']);
      $t[] = time();
      ecrireJson($fip, $t);
    }
    $nom = 'e-' . sprintf('%.6f', microtime(true)) . '-' . bin2hex(random_bytes(4));
    $tmp = "$dm/$nom.tmp";
    if (file_put_contents($tmp, $corps, LOCK_EX) === false || !rename($tmp, "$dm/$nom.rg")) { @unlink($tmp); reponse(500, ['erreur' => 'Écriture impossible']); }
    reponse(200, ['ok' => true]);
  }
  if ($json) reponse(400, ['erreur' => 'Opération inconnue']);
  // Simple affichage (GET sans effet : les aperçus de lien des messageries ne déclenchent rien)
  $nonce = base64_encode(random_bytes(16));
  http_response_code(200);
  header('Content-Type: text/html; charset=utf-8');
  header("Content-Security-Policy: default-src 'none'; script-src 'nonce-$nonce'; style-src 'unsafe-inline'; connect-src 'self'; img-src data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
  echo str_replace('@@NONCE@@', $nonce, PAGE_MC);
  exit;
}

// =====================================================================
// 2. Appels de RG et de l'app mobile : jeton dans X-RG-Jeton
// =====================================================================
$hj = hash('sha256', $_SERVER['HTTP_X_RG_JETON'] ?? '');
$proprio = hash_equals(JETON_SHA256, $hj);
$boite = $dir;
$max = MAX_TOTAL;
if (!$proprio) {
  $trouve = null;
  foreach (lireJson($fichierInvites, []) as $k => $x)
    if (!empty($x['jeton']) && empty($x['revoque']) && hash_equals($x['jeton'], $hj)) { $trouve = $k; break; }
  if ($trouve === null) refus();
  $boite = "$dir/boites/$trouve";
  $invite = lireJson($fichierInvites, [])[$trouve];
  if (!is_dir($boite)) @mkdir($boite, 0700);
  $max = MAX_INVITE;
}
if (is_file($fichierEchecs)) @unlink($fichierEchecs);
$f = $_GET['f'] ?? '';
$op = $_GET['op'] ?? '';
$methode = $_SERVER['REQUEST_METHOD'];

// Mise à jour depuis RG : zip de la version publiée, pour toute boîte valide
if ($f === '' && $op === 'telecharger') {
  $os = $_GET['os'] ?? '';
  if (!in_array($os, ['mac', 'windows'], true) || !is_file("$dir/paquets/RG-$os.zip")) reponse(404, ['erreur' => 'Aucune version publiée pour ce système']);
  if (!$proprio) {
    $invites = lireJson($fichierInvites, []);
    $paquet = infosPaquet();
    $invites[$trouve]['telechargements'][] = ['le' => gmdate('c'), 'os' => $os, 'version' => $paquet['version'] ?? '', 'depuis' => 'RG'];
    $invites[$trouve]['telechargements'] = array_slice($invites[$trouve]['telechargements'], -20);
    ecrireJson($fichierInvites, $invites);
  }
  header('Content-Type: application/zip');
  header('Content-Length: ' . filesize("$dir/paquets/RG-$os.zip"));
  readfile("$dir/paquets/RG-$os.zip");
  exit;
}

// Clé Soutien de l'invité·e, envoyée par son RG
if ($f === '' && $op === 'soutien' && !$proprio) {
  if ($methode !== 'POST') reponse(405, ['erreur' => 'Méthode refusée']);
  $d = json_decode(file_get_contents('php://input', false, null, 0, 4096), true) ?: [];
  $c = verifierCleSoutien($d['cle'] ?? '');
  if ($c === null) reponse(400, ['erreur' => function_exists('openssl_verify') ? 'Clé Soutien non valide' : 'Serveur : extension PHP openssl absente']);
  $invites = lireJson($fichierInvites, []);
  $invites[$trouve]['soutien'] = $c;
  ecrireJson($fichierInvites, $invites);
  reponse(200, ['soutien' => infosSoutien($invites[$trouve])]);
}

// Demandes de disponibilité de cette boîte (personne qui invite ou invité·e) : création, liste des réponses, suppression
if ($f === '' && in_array($op, ['dispos', 'dispo-creer', 'dispo-suppr'], true)) {
  $qui = $proprio ? '' : $trouve;
  $miennes = [];
  foreach (glob("$dir/dispos/*", GLOB_ONLYDIR) ?: [] as $c) {
    $m = lireJson("$c/meta.json", []);
    if (($m['boite'] ?? null) === $qui) $miennes[basename($c)] = $m;
  }
  if ($op === 'dispos') {
    $l = [];
    foreach ($miennes as $h => $m) $l[$h] = ['rev' => @file_get_contents("$dir/dispos/$h/reponse.rev") ?: '', 'expire' => gmdate('c', (int)($m['expire'] ?? 0))];
    reponse(200, ['dispos' => $l]);
  }
  if ($methode !== 'POST') reponse(405, ['erreur' => 'Méthode refusée']);
  $d = json_decode(file_get_contents('php://input', false, null, 0, MAX_DEMANDE + 4096), true) ?: [];
  $h = (string)($d['h'] ?? '');
  if (!preg_match('/^[a-f0-9]{64}$/', $h)) reponse(400, ['erreur' => 'Identifiant invalide']);
  $dd = "$dir/dispos/$h";
  if (is_dir($dd) && !isset($miennes[$h])) reponse(403, ['erreur' => 'Demande d\'une autre boîte']);
  if ($op === 'dispo-suppr') {
    if (is_dir($dd)) supprimerDossier($dd);
    reponse(200, ['ok' => true]);
  }
  if (!$proprio && in_array(etatSoutien($invite), ['absent', 'expire'], true))
    reponse(402, ['erreur' => 'Demandes de disponibilité réservées aux personnes qui soutiennent RGtool (Paramètres → Soutenir RGtool)']);
  $data = (string)($d['data'] ?? '');
  if (strlen($data) > MAX_DEMANDE) reponse(413, ['erreur' => 'Demande trop longue']);
  if (strncmp($data, 'rg1:', 4) !== 0) reponse(400, ['erreur' => 'Contenu non chiffré refusé']);
  if (!is_dir($dd) && count($miennes) >= MAX_DEMANDES) reponse(507, ['erreur' => 'Trop de demandes ouvertes : clôturez les anciennes dans RG']);
  $expire = strtotime((string)($d['expire'] ?? '') . 'T23:59:59Z');
  if ($expire === false || $expire < time() - 86400 || $expire > time() + 400 * 86400) reponse(400, ['erreur' => 'Date limite invalide']);
  if (!is_dir($dd) && !mkdir($dd, 0700)) reponse(500, ['erreur' => 'Écriture impossible']);
  file_put_contents("$dd/demande.rg", $data, LOCK_EX);
  ecrireJson("$dd/meta.json", ['boite' => $qui, 'cree' => $miennes[$h]['cree'] ?? time(), 'expire' => $expire]);
  reponse(200, ['ok' => true]);
}

// Liens de saisie de la main courante de cette boîte : création, messages en attente, relevé, effacement
if ($f === '' && in_array($op, ['mc', 'mc-creer', 'mc-releve', 'mc-effacer', 'mc-suppr', 'mc-consigne', 'mc-consignes', 'mc-consigne-suppr'], true)) {
  $qui = $proprio ? '' : $trouve;
  $miens = [];
  foreach (glob("$dir/mc/*", GLOB_ONLYDIR) ?: [] as $c) {
    $m = lireJson("$c/meta.json", []);
    if (($m['boite'] ?? null) === $qui) $miens[basename($c)] = $m;
  }
  if ($op === 'mc') {
    $l = [];
    $c = [];
    foreach ($miens as $h => $m) { $l[$h] = count(glob("$dir/mc/$h/e-*.rg") ?: []); $c[$h] = count(glob("$dir/mc/$h/c-*.rg") ?: []); }
    reponse(200, ['liens' => $l, 'consignes' => $c]);
  }
  // Consigne envoyée à plusieurs liens (chiffrée avec la clé de chacun) : {envois: [{h, data}]}
  if ($op === 'mc-consigne') {
    if ($methode !== 'POST') reponse(405, ['erreur' => 'Méthode refusée']);
    if (!$proprio && in_array(etatSoutien($invite), ['absent', 'expire'], true))
      reponse(402, ['erreur' => 'Consignes réservées aux personnes qui soutiennent RGtool (Paramètres → Soutenir RGtool)']);
    $d = json_decode(file_get_contents('php://input', false, null, 0, 600 * (MAX_MC_CONSIGNE + 200)), true) ?: [];
    $envois = is_array($d['envois'] ?? null) ? array_slice($d['envois'], 0, 500) : [];
    $noms = [];
    $refus = [];
    foreach ($envois as $e) {
      $h = (string)($e['h'] ?? '');
      $data = (string)($e['data'] ?? '');
      if (!preg_match('/^[a-f0-9]{64}$/', $h) || !isset($miens[$h])) { $refus[] = $h; continue; }
      if (strlen($data) > MAX_MC_CONSIGNE || strncmp($data, 'rg1:', 4) !== 0) { $refus[] = $h; continue; }
      if (($miens[$h]['expire'] ?? 0) < time()) { $refus[] = $h; continue; }
      $dm = "$dir/mc/$h";
      $nom = 'c-' . sprintf('%.6f', microtime(true)) . '-' . bin2hex(random_bytes(4));
      $tmp = "$dm/$nom.tmp";
      if (file_put_contents($tmp, $data, LOCK_EX) === false || !rename($tmp, "$dm/$nom.rg")) { @unlink($tmp); $refus[] = $h; continue; }
      $toutes = glob("$dm/c-*.rg") ?: [];
      foreach (array_slice($toutes, 0, max(0, count($toutes) - MAX_MC_CONSIGNES)) as $vieille) @unlink($vieille);
      $noms[$h] = $nom;
    }
    reponse(200, ['noms' => $noms, 'refus' => $refus]);
  }
  if ($methode !== 'POST') reponse(405, ['erreur' => 'Méthode refusée']);
  $d = json_decode(file_get_contents('php://input', false, null, 0, MAX_MC_INVITATION + 65536), true) ?: [];
  $h = (string)($d['h'] ?? '');
  if (!preg_match('/^[a-f0-9]{64}$/', $h)) reponse(400, ['erreur' => 'Identifiant invalide']);
  $dm = "$dir/mc/$h";
  if (is_dir($dm) && !isset($miens[$h])) reponse(403, ['erreur' => 'Lien d\'une autre boîte']);
  if ($op === 'mc-suppr') {
    if (is_dir($dm)) supprimerDossier($dm);
    reponse(200, ['ok' => true]);
  }
  if ($op === 'mc-consignes') {
    $l = [];
    foreach (glob("$dm/c-*.rg") ?: [] as $c) $l[basename($c, '.rg')] = file_get_contents($c);
    reponse(200, ['consignes' => $l]);
  }
  if ($op === 'mc-consigne-suppr') {
    foreach ((array)($d['noms'] ?? []) as $n)
      if (is_string($n) && preg_match('/^c-[0-9.]+-[a-f0-9]{8}$/', $n)) @unlink("$dm/$n.rg");
    reponse(200, ['ok' => true]);
  }
  if ($op === 'mc-releve') {
    $l = [];
    foreach (array_slice(glob("$dm/e-*.rg") ?: [], 0, 500) as $c) $l[basename($c, '.rg')] = file_get_contents($c);
    reponse(200, ['messages' => $l]);
  }
  if ($op === 'mc-effacer') {
    foreach ((array)($d['noms'] ?? []) as $n)
      if (is_string($n) && preg_match('/^e-[0-9.]+-[a-f0-9]{8}$/', $n)) @unlink("$dm/$n.rg");
    reponse(200, ['ok' => true]);
  }
  // mc-creer (aussi pour changer la date de fin ou clore : expire dans le passé)
  if (!$proprio && in_array(etatSoutien($invite), ['absent', 'expire'], true))
    reponse(402, ['erreur' => 'Liens de main courante réservés aux personnes qui soutiennent RGtool (Paramètres → Soutenir RGtool)']);
  $data = (string)($d['data'] ?? '');
  if (strlen($data) > MAX_MC_INVITATION) reponse(413, ['erreur' => 'Lien trop long']);
  if (strncmp($data, 'rg1:', 4) !== 0) reponse(400, ['erreur' => 'Contenu non chiffré refusé']);
  if (!is_dir($dm) && count($miens) >= MAX_MC_LIENS) reponse(507, ['erreur' => 'Trop de liens : retirez les anciens dans RG']);
  $expire = strtotime((string)($d['expire'] ?? '') . 'T23:59:59Z');
  if ($expire === false || $expire > time() + 400 * 86400) reponse(400, ['erreur' => 'Date de fin invalide']);
  if (!is_dir($dm) && !mkdir($dm, 0700)) reponse(500, ['erreur' => 'Écriture impossible']);
  file_put_contents("$dm/invitation.rg", $data, LOCK_EX);
  ecrireJson("$dm/meta.json", ['boite' => $qui, 'cree' => $miens[$h]['cree'] ?? time(), 'expire' => $expire, 'public' => !empty($d['public'])]);
  reponse(200, ['ok' => true]);
}

// Gestion des invitations et des versions : réservée à la personne qui invite
if ($f === '' && $op !== '') {
  if (!$proprio) reponse(403, ['erreur' => 'Réservé à la personne qui invite']);
  $invites = lireJson($fichierInvites, []);
  if ($op === 'invites') {
    $l = [];
    foreach ($invites as $k => $x) {
      $l[$k] = ['nom' => $x['nom'] ?? '', 'cree' => $x['cree'] ?? '', 'inscrit' => $x['inscrit'] ?? '', 'revoque' => !empty($x['revoque']),
        'telechargements' => $x['telechargements'] ?? [], 'taille' => is_dir("$dir/boites/$k") ? tailleDossier("$dir/boites/$k") : 0,
        'soutien' => infosSoutien($x), 'licence' => !empty($x['cleSoutien'])];
    }
    reponse(200, ['invites' => $l, 'paquet' => infosPaquet()]);
  }
  if ($methode !== 'POST') reponse(405, ['erreur' => 'Méthode refusée']);
  if ($op === 'paquet') {
    $os = $_GET['os'] ?? '';
    if (!in_array($os, ['mac', 'windows'], true)) reponse(400, ['erreur' => 'Système inconnu']);
    $tmp = "$dir/paquets/.envoi-" . bin2hex(random_bytes(4));
    $in = fopen('php://input', 'rb');
    $out = fopen($tmp, 'wb');
    $n = stream_copy_to_stream($in, $out, MAX_PAQUET + 1);
    fclose($in); fclose($out);
    if ($n === false || $n > MAX_PAQUET || $n < 1000) { @unlink($tmp); reponse(413, ['erreur' => 'Zip absent ou trop gros']); }
    if (file_get_contents($tmp, false, null, 0, 2) !== 'PK') { @unlink($tmp); reponse(400, ['erreur' => 'Ce n\'est pas un zip']); }
    if (!rename($tmp, "$dir/paquets/RG-$os.zip")) { @unlink($tmp); reponse(500, ['erreur' => 'Écriture impossible']); }
    reponse(200, ['ok' => true, 'taille' => $n]);
  }
  $d = json_decode(file_get_contents('php://input', false, null, 0, 65536), true) ?: [];
  if ($op === 'publier') {
    if (!preg_match('/^\d+\.\d+\.\d+$/', $d['version'] ?? '')) reponse(400, ['erreur' => 'Version invalide']);
    ecrireJson($fichierVersion, ['version' => $d['version'], 'le' => gmdate('c'), 'notes' => mb_substr((string)($d['notes'] ?? ''), 0, 2000)]);
    reponse(200, ['paquet' => infosPaquet()]);
  }
  $id = $d['id'] ?? '';
  if (!preg_match('/^[a-z0-9]{6,40}$/', $id)) reponse(400, ['erreur' => 'Identifiant invalide']);
  if ($op === 'inviter') {
    if (!preg_match('/^[a-f0-9]{64}$/', $d['code'] ?? '')) reponse(400, ['erreur' => 'Code invalide']);
    $invites[$id] = array_merge($invites[$id] ?? ['cree' => gmdate('c'), 'telechargements' => []],
      ['nom' => mb_substr((string)($d['nom'] ?? ''), 0, 120), 'de' => mb_substr((string)($d['de'] ?? ''), 0, 120), 'code' => $d['code'], 'revoque' => false]);
    ecrireJson($fichierInvites, $invites);
    reponse(200, ['ok' => true]);
  }
  if (!isset($invites[$id])) reponse(404, ['erreur' => 'Invitation inconnue']);
  // Licence offerte (testeur·euse) : clé Soutien fabriquée par RG, remise à l'invité·e par la liste
  if ($op === 'licence') {
    $c = verifierCleSoutien($d['cle'] ?? '');
    if ($c === null) reponse(400, ['erreur' => function_exists('openssl_verify') ? 'Clé Soutien non valide' : 'Serveur : extension PHP openssl absente']);
    $invites[$id]['soutien'] = $c;
    $invites[$id]['cleSoutien'] = trim((string)$d['cle']);
    ecrireJson($fichierInvites, $invites);
    reponse(200, ['ok' => true]);
  }
  if ($op === 'revoquer') {
    $invites[$id]['revoque'] = !empty($d['revoque']);
    ecrireJson($fichierInvites, $invites);
    reponse(200, ['ok' => true]);
  }
  if ($op === 'oublier') {
    unset($invites[$id]);
    ecrireJson($fichierInvites, $invites);
    if (is_dir("$dir/boites/$id")) supprimerDossier("$dir/boites/$id");
    reponse(200, ['ok' => true]);
  }
  reponse(400, ['erreur' => 'Opération inconnue']);
}

// Liste : nom → révision (+ dernière version de RG publiée)
if ($f === '') {
  $l = [];
  foreach (glob("$boite/*.rg") ?: [] as $c) {
    $n = basename($c, '.rg');
    $l[$n] = @file_get_contents("$boite/$n.rev") ?: '0';
  }
  reponse(200, ['fichiers' => $l, 'heure' => gmdate('c'), 'version' => VERSION_SERVEUR, 'proprio' => $proprio, 'paquet' => infosPaquet(),
    'soutien' => $proprio ? null : infosSoutien($invite), 'cleSoutien' => $proprio ? '' : ($invite['cleSoutien'] ?? '')]);
}
if (!preg_match('/^[a-z0-9-]{1,80}$/', $f)) reponse(400, ['erreur' => 'Nom invalide']);
$chemin = "$boite/$f.rg";

if ($methode === 'GET') {
  if (!is_file($chemin)) reponse(404, ['erreur' => 'Absent']);
  reponse(200, ['rev' => @file_get_contents("$boite/$f.rev") ?: '0', 'data' => file_get_contents($chemin)]);
}
if ($methode !== 'POST') reponse(405, ['erreur' => 'Méthode refusée']);
if ($op === 'supprimer') {
  @unlink($chemin);
  @unlink("$boite/$f.rev");
  reponse(200, ['ok' => true]);
}
if (!$proprio && in_array(etatSoutien($invite), ['absent', 'expire'], true))
  reponse(402, ['erreur' => etatSoutien($invite) === 'absent'
    ? 'Synchronisation en ligne réservée aux personnes qui soutiennent RGtool : activez votre clé Soutien dans RG (Paramètres → Soutenir RGtool)'
    : 'Clé Soutien expirée depuis plus de 30 jours : synchronisation en lecture seule. Renouvelez votre soutien pour la rétablir']);
$corps = file_get_contents('php://input', false, null, 0, MAX_FICHIER + 1);
if ($corps === false || strlen($corps) > MAX_FICHIER) reponse(413, ['erreur' => 'Envoi trop gros']);
if (strncmp($corps, 'rg1:', 4) !== 0) reponse(400, ['erreur' => 'Contenu non chiffré refusé']);
if (tailleDossier($boite) + strlen($corps) > $max) reponse(507, ['erreur' => 'Espace plein : ouvrez RG pour vider les envois']);
$tmp = "$chemin.tmp" . bin2hex(random_bytes(4));
if (file_put_contents($tmp, $corps, LOCK_EX) === false || !rename($tmp, $chemin)) { @unlink($tmp); reponse(500, ['erreur' => 'Écriture impossible']); }
$rev = bin2hex(random_bytes(6));
file_put_contents("$boite/$f.rev", $rev, LOCK_EX);
reponse(200, ['rev' => $rev]);
