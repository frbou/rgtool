#!/bin/bash
# Double-cliquez sur ce fichier pour lancer RG.
cd "$(dirname "$0")" || exit 1
MA_FENETRE=$(tty 2>/dev/null)
case "$(uname -m)" in
  arm64) BIN="./app/RG-mac-arm64" ;;
  *)     BIN="./app/RG-mac-intel" ;;
esac
# Retire le marqueur « téléchargé depuis internet » qui bloque le lancement.
xattr -dr com.apple.quarantine . 2>/dev/null
chmod +x "$BIN" 2>/dev/null
"$BIN" -data "./data"
CODE=$?
echo
# RG quitté normalement (bouton ⏻) : la fenêtre Terminal se ferme toute seule.
# En cas d'erreur, elle reste ouverte pour qu'on puisse lire le message.
if [ "$CODE" -eq 0 ] && [ "$TERM_PROGRAM" = "Apple_Terminal" ] && [ -n "$MA_FENETRE" ]; then
  (sleep 0.5; osascript -e "tell application \"Terminal\"
    repeat with w in windows
      try
        if tty of selected tab of w is \"$MA_FENETRE\" then close w saving no
      end try
    end repeat
  end tell" >/dev/null 2>&1) &
  disown
  exit 0
fi
read -r -p "Appuyez sur Entrée pour fermer cette fenêtre."
