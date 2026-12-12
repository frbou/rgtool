<?php
// RG : boîte d'échange chiffrée entre RG et l'app mobile RG Jour J, et diffusion de RG
// aux régisseur·euses invité·es (lien personnel, révocable).
// Aucune base de données : un fichier par envoi, dans le dossier « donnees » (interdit en lecture directe).
// Les contenus sont chiffrés (AES-256) par RG et l'app mobile : ce serveur ne peut pas les lire.
// Fichier généré par RG (Paramètres → Synchronisation en ligne) ; il contient seulement le haché du jeton d'accès.
const JETON_SHA256 = '@@JETON@@';
const ORIGINES = ['https://frbou.github.io'];
const MAX_FICHIER = 40 * 1024 * 1024;
const MAX_TOTAL = 400 * 1024 * 1024;   // boîte de la personne qui invite
const MAX_INVITE = 200 * 1024 * 1024;  // boîte de chaque invité·e
const MAX_PAQUET = 120 * 1024 * 1024;  // zip de RG
const VERSION_SERVEUR = 6;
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
foreach (['echecs', 'boites', 'paquets'] as $s) if (!is_dir("$dir/$s")) @mkdir("$dir/$s", 0700);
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
    header('Content-Type: application/zip');
    header('Content-Length: ' . filesize("$dir/paquets/RG-$dl.zip"));
    header('Content-Disposition: attachment; filename="' . $nomZip . '"');
    readfile("$dir/paquets/RG-$dl.zip");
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
    . '<li>RG s\'ouvre dans votre navigateur. Au premier lancement, renseignez votre nom puis <b>collez ce lien d\'invitation</b> : il active la synchronisation avec votre téléphone et vous prévient des nouvelles versions.</li></ol>'
    . '<div class="lien">' . h($lien) . '</div>'
    . '<p class="muted">Ce lien est personnel : ne le transmettez pas. Pour essayer sans vos données, « Lancer RG (démo) » ouvre un jeu de données fictif. Le guide d\'utilisation est dans le dossier RG.</p>';
  page(200, 'RGtool — régie générale', $corps);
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

// Gestion des invitations et des versions : réservée à la personne qui invite
if ($f === '' && $op !== '') {
  if (!$proprio) reponse(403, ['erreur' => 'Réservé à la personne qui invite']);
  $invites = lireJson($fichierInvites, []);
  if ($op === 'invites') {
    $l = [];
    foreach ($invites as $k => $x) {
      $l[$k] = ['nom' => $x['nom'] ?? '', 'cree' => $x['cree'] ?? '', 'inscrit' => $x['inscrit'] ?? '', 'revoque' => !empty($x['revoque']),
        'telechargements' => $x['telechargements'] ?? [], 'taille' => is_dir("$dir/boites/$k") ? tailleDossier("$dir/boites/$k") : 0,
        'soutien' => infosSoutien($x)];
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
    'soutien' => $proprio ? null : infosSoutien($invite)]);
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
