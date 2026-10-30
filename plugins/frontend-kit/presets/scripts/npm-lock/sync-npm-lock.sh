#!/bin/bash

# Rigenera package-lock.json dal package.json corrente, per le pipeline di
# rilascio che restano su npm anche quando lo sviluppo usa un altro package
# manager (pnpm, yarn, bun).
#
# Senza questo script package-lock.json resta fermo alla prima generazione e
# diverge in silenzio dal lockfile di sviluppo reale, finché la pipeline non
# installa dipendenze vecchie o rotte.
#
# Pensato come script "postinstall" del package.json, così si rigenera a ogni
# install del package manager di sviluppo:
#   "postinstall": "bash ./scripts/sync-npm-lock.sh"
#
# Non fa fallire mai l'install in corso: un lockfile di rilascio disallineato
# è un problema per la pipeline, non per chi sta solo installando le
# dipendenze in locale.

set -u

if [ -f pnpm-lock.yaml ] || [ -f yarn.lock ] || [ -f bun.lockb ]; then
    if ! command -v npm > /dev/null 2>&1; then
        echo "⚠️  npm non è installato: package-lock.json non è stato rigenerato."
        echo "   La pipeline di rilascio lo userà comunque: installalo prima del prossimo rilascio."
        exit 0
    fi

    echo "🔄 Rigenerazione di package-lock.json per la pipeline di rilascio (npm)..."

    # --ignore-scripts evita di rilanciare questo stesso postinstall (ricorsione)
    # e qualunque altro lifecycle script: qui serve solo il lockfile, non una
    # install vera.
    if npm install --package-lock-only --ignore-scripts --silent; then
        echo "✅ package-lock.json aggiornato."
    else
        echo "⚠️  Rigenerazione di package-lock.json fallita: la pipeline di rilascio potrebbe usare un lockfile non aggiornato."
    fi
else
    echo "ℹ️  npm è già il package manager di sviluppo: package-lock.json si aggiorna da solo."
fi
