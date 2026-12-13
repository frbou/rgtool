<?php
// RG : boîte d'échange chiffrée entre RG et l'app mobile RG Jour J, diffusion de RG
// aux régisseur·euses invité·es (lien personnel, révocable) et demandes de disponibilité
// aux intermittent·es (?d=… : page de réponse ; la clé du lien, après #, ne vient jamais ici).
// Aucune base de données : un fichier par envoi, dans le dossier « donnees » (interdit en lecture directe).
// Les contenus sont chiffrés (AES-256) par RG et l'app mobile : ce serveur ne peut pas les lire.
// Fichier généré par RG (Paramètres → Synchronisation en ligne) ; il contient seulement le haché du jeton d'accès.
const JETON_SHA256 = '@@JETON@@';
const ORIGINES = ['https://frbou.github.io'];
const MAX_FICHIER = 40 * 1024 * 1024;
const MAX_TOTAL = 400 * 1024 * 1024;   // boîte de la personne qui invite
const MAX_INVITE = 200 * 1024 * 1024;  // boîte de chaque invité·e
const MAX_PAQUET = 120 * 1024 * 1024;  // zip de RG
const VERSION_SERVEUR = 10;
const MAX_DEMANDE = 256 * 1024;  // demande de disponibilité (chiffrée)
const MAX_REPONSE = 64 * 1024;   // réponse d'un·e intermittent·e (chiffrée)
const MAX_DEMANDES = 1000;       // demandes ouvertes par boîte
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
foreach (['echecs', 'boites', 'paquets', 'dispos'] as $s) if (!is_dir("$dir/$s")) @mkdir("$dir/$s", 0700);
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
