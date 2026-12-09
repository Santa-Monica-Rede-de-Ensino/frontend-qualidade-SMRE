function randomCpf() {
  return String(10000000000 + Math.floor(Math.random() * 89999999999));
}

module.exports = { randomCpf };
