// Il sistema operativo sceglie una sola implementazione. L'altra non viene mai
// caricata, e per questo la misura di copertura la esclude su questa piattaforma.
module.exports = process.platform === 'win32' ? require('./win32') : require('./posix');
