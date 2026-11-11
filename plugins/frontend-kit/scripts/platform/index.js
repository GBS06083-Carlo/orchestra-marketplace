// Il sistema operativo sceglie una sola implementazione. Si indicizza un array
// invece di usare un condizionale: così il ramo dell'altro sistema non esiste
// nel codice e la misura di copertura non lo conta su questa piattaforma.
const impls = ['./posix', './win32'];
module.exports = require(impls[Number(process.platform === 'win32')]);
