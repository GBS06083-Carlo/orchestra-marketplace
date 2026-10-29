#!/bin/bash

# Verifica che il certificato HTTPS locale esista e sia ancora valido; se manca,
# è scaduto o è illeggibile, lo rigenera con generate-ssl-cert.sh.
#
# Pensato per stare davanti allo script `start:https`, dove un certificato scaduto
# si manifesta altrimenti come un errore oscuro del dev server.
#
# Legge le stesse variabili di generate-ssl-cert.sh: SSL_DIR, SSL_NAME.

set -u

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SSL_DIR="${SSL_DIR:-ssl}"
SSL_NAME="${SSL_NAME:-localhost}"
CERT="$SSL_DIR/$SSL_NAME.crt"
KEY="$SSL_DIR/$SSL_NAME.key"

needs_regen=false

if [ ! -f "$CERT" ] || [ ! -f "$KEY" ]; then
    echo "🔍 Certificato HTTPS non trovato."
    needs_regen=true
elif ! openssl x509 -in "$CERT" -noout > /dev/null 2>&1; then
    # Prima la leggibilità: su un file corrotto -checkend fallirebbe lo stesso, ma
    # il messaggio direbbe "scaduto", che manda a cercare la causa sbagliata.
    echo "🔍 Certificato HTTPS illeggibile o corrotto."
    needs_regen=true
elif ! openssl x509 -in "$CERT" -noout -checkend 86400 > /dev/null 2>&1; then
    # Soglia a 24 ore: rigenerare oggi evita di scoprirlo domani a metà lavoro.
    echo "🔍 Certificato HTTPS scaduto o in scadenza entro 24 ore."
    needs_regen=true
fi

if [ "$needs_regen" = true ]; then
    "$SCRIPT_DIR/generate-ssl-cert.sh" --force
else
    echo "✅ Certificato HTTPS valido."
fi
