#!/bin/bash

# Genera un certificato HTTPS localmente attendibile per lo sviluppo, con mkcert
# (https://github.com/FiloSottile/mkcert).
#
# Perché mkcert e non un self-signed con openssl: mkcert emette da una CA locale
# registrata nel trust store di sistema (`mkcert -install`), quindi il certificato
# è attendibile anche per le sotto-risorse — fetch, iframe, worker — non solo per
# la navigazione diretta. Un self-signed supera l'avviso del browser sulla pagina
# e poi fa fallire in silenzio tutto ciò che la pagina carica.
#
# Personalizzabile dall'ambiente, con default adatti a un progetto qualunque:
#   SSL_DIR    cartella di destinazione          (default: ssl)
#   SSL_NAME   nome dei due file, senza suffisso (default: localhost)
#   SSL_HOSTS  host coperti dal certificato      (default: localhost "*.localhost" 127.0.0.1 ::1)
#   SSL_PORT   porta citata nei messaggi finali  (default: 4200)

set -u

SSL_DIR="${SSL_DIR:-ssl}"
SSL_NAME="${SSL_NAME:-localhost}"
SSL_PORT="${SSL_PORT:-4200}"
CERT="$SSL_DIR/$SSL_NAME.crt"
KEY="$SSL_DIR/$SSL_NAME.key"

# Parola per parola, così un SSL_HOSTS con più host resta più argomenti e non uno solo.
if [ -n "${SSL_HOSTS:-}" ]; then
    read -r -a HOSTS <<< "$SSL_HOSTS"
else
    HOSTS=(localhost "*.localhost" 127.0.0.1 ::1)
fi

# --force salta la conferma interattiva: è così che lo invoca check-ssl-cert.sh.
FORCE=false
if [[ "${1:-}" == "--force" || "${1:-}" == "-f" ]]; then
    FORCE=true
fi

# Il comando da suggerire dipende dal package manager del progetto, e dirne uno
# sbagliato manda l'utente a installare ciò che non usa.
run_cmd() {
    if [ -f pnpm-lock.yaml ]; then echo "pnpm run"
    elif [ -f yarn.lock ]; then echo "yarn"
    elif [ -f bun.lockb ]; then echo "bun run"
    else echo "npm run"
    fi
}

echo "🔐 Generazione del certificato HTTPS locale (mkcert)..."

if ! command -v mkcert > /dev/null 2>&1; then
    echo "❌ mkcert non è installato."
    echo "   macOS:  brew install mkcert nss"
    echo "   Linux:  consulta https://github.com/FiloSottile/mkcert#installation"
    echo "   Poi, una volta sola: mkcert -install"
    exit 1
fi

mkdir -p "$SSL_DIR"

if [ -f "$CERT" ] && [ -f "$KEY" ] && [ "$FORCE" = false ]; then
    echo "⚠️  Il certificato esiste già in $SSL_DIR/."
    read -p "Vuoi rigenerarlo? (s/n): " -n 1 -r
    echo
    if [[ ! $REPLY =~ ^[Ss]$ ]]; then
        echo "✅ Operazione annullata: certificato esistente mantenuto."
        exit 0
    fi
fi

if ! mkcert -cert-file "$CERT" -key-file "$KEY" "${HOSTS[@]}"; then
    echo "❌ Generazione del certificato fallita."
    exit 1
fi

echo "✅ Certificato generato."
echo ""
echo "📁 File:"
echo "   - $CERT (certificato)"
echo "   - $KEY (chiave privata)"
echo ""
echo "🚀 Avvio in HTTPS:  $(run_cmd) start:https"
echo "🌐 Indirizzo:       https://$SSL_NAME:$SSL_PORT"
echo ""
echo "🔒 Il certificato è emesso dalla CA locale di mkcert. Se il browser mostra"
echo "   ancora un avviso, quella CA non è nel trust store: eseguila una volta con"
echo "   mkcert -install"
echo ""
echo "⚠️  $SSL_DIR/ contiene una chiave privata: tienila fuori dal versionamento."
