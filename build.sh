#!/bin/bash
# Construit la distribution à copier sur la clé : dist/RG/
set -euo pipefail
cd "$(dirname "$0")"
VERSION="${VERSION:-1.86.3}"

echo "→ Interface web (tests des calculs, puis compilation)"
(cd web && (npm ci --silent || npm install --silent) && npm test --silent && npm run build --silent)
# Outils de l'app mobile : mêmes calculs que RG (copie exacte, l'app n'a pas d'étape de compilation)
cp web/src/outils.js mobile/outils.js
cp web/src/timers.js mobile/timers.js

echo "→ Contrôle et tests serveur"
(cd server && go vet ./... && go test ./...)

OUT=dist/RG
rm -rf dist && mkdir -p "$OUT/app"
LD="-s -w -X main.version=$VERSION"
echo "→ Exécutables"
(cd server
 GOOS=darwin  GOARCH=arm64 CGO_ENABLED=0 go build -trimpath -ldflags "$LD" -o "../$OUT/app/RG-mac-arm64" .
 GOOS=darwin  GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags "$LD" -o "../$OUT/app/RG-mac-intel" .
 GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags "$LD" -o "../$OUT/app/RG-windows.exe" .
 GOOS=linux   GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags "$LD" -o "../$OUT/app/RG-linux" .)

cp server/web/guide.html "$OUT/Guide d'utilisation.html"
cp launcher/"Lancer RG.command" launcher/"Lancer RG (Windows).bat" launcher/"Lancer RG (démo).command" launcher/"Lancer RG démo (Windows).bat" launcher/"Lancer RG (Linux).sh" launcher/"Lancer RG démo (Linux).sh" launcher/LISEZMOI.txt "$OUT/"
# Licence (GPL v3) et mentions des logiciels tiers inclus, obligatoires avec les programmes
cp LICENSE "$OUT/LICENSE.txt"
node web/mentions-tierces.mjs "$(cd server && go env GOROOT)" > "$OUT/LICENCES-TIERCES.txt"
chmod +x "$OUT/Lancer RG.command" "$OUT/Lancer RG (démo).command" "$OUT"/*Linux*.sh "$OUT"/app/RG-*
(cd dist && zip -qr "RG-$VERSION-cle-usb.zip" RG)
echo "✓ dist/RG-$VERSION-cle-usb.zip"
