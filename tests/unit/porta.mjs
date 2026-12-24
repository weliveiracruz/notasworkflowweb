// Porta sorteada para os servidores dos testes de unidade, fora das que o fetch recusa ("bad port").
const REFUSED = new Set([5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669, 6679, 6697]);
export function randomPort(from, count) {
  for (;;) { const p = from + Math.floor(Math.random() * count); if (!REFUSED.has(p)) return p; }
}
