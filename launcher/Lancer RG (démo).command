#!/bin/bash
# Double-cliquez pour ouvrir RG avec un jeu de données de démonstration
# (dossier data-demo/, séparé de vos vraies données dans data/).
# Pour repartir d'une démo neuve : RG fermé, supprimez le dossier data-demo/.
cd "$(dirname "$0")" || exit 1
MA_FENETRE=$(tty 2>/dev/null)
case "$(uname -m)" in
  arm64) BIN="./app/RG-mac-arm64" ;;
  *)     BIN="./app/RG-mac-intel" ;;
esac
xattr -dr com.apple.quarantine . 2>/dev/null
chmod +x "$BIN" 2>/dev/null
"$BIN" -data "./data-demo" -demo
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
