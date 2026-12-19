#!/bin/bash
# Lance RG sous Linux : dans un terminal, bash « Lancer RG (Linux).sh »
# (ou double-clic si le gestionnaire de fichiers propose « Exécuter »).
cd "$(dirname "$0")" || exit 1
BIN="./app/RG-linux"
chmod +x "$BIN" 2>/dev/null
if [ ! -x "$BIN" ]; then
  # Clé montée sans droit d'exécution (exFAT, noexec) : on lance une copie du
  # programme depuis le dossier personnel. RG_PROGRAMME garde l'emplacement
  # d'origine (mises à jour, diffusion).
  COPIE="${XDG_CACHE_HOME:-$HOME/.cache}/rgtool"
  mkdir -p "$COPIE" && cp "$BIN" "$COPIE/RG-linux" && chmod +x "$COPIE/RG-linux" || {
    echo "Impossible de préparer RG (copie dans $COPIE)."; read -r -p "Appuyez sur Entrée pour fermer."; exit 1; }
  export RG_PROGRAMME="$(pwd)/app/RG-linux"
  BIN="$COPIE/RG-linux"
fi
"$BIN" -data "./data" "$@"
CODE=$?
[ "$CODE" -eq 0 ] && exit 0
echo
[ -t 0 ] && read -r -p "RG s'est arrêté avec une erreur ($CODE). Appuyez sur Entrée pour fermer."
exit "$CODE"
