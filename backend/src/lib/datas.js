// Datas civis no fuso do Brasil. O servidor pode estar em UTC ou em outro fuso,
// então "hoje" nunca vem de new Date().getDate(): sempre de Intl com timeZone explícito.
const FUSO_BRASIL = 'America/Sao_Paulo';

const formatador = new Intl.DateTimeFormat('pt-BR', {
  timeZone: FUSO_BRASIL,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function hojeEmSaoPaulo(agora = new Date()) {
  const partes = formatador.formatToParts(agora);
  const obter = (tipo) => Number(partes.find((parte) => parte.type === tipo).value);
  return { ano: obter('year'), mes: obter('month'), dia: obter('day') };
}

function ehBissexto(ano) {
  return (ano % 4 === 0 && ano % 100 !== 0) || ano % 400 === 0;
}

// Nascido em 29/02 recebe os parabéns em 28/02 quando o ano não é bissexto.
function ehAniversarioHoje(nascimentoIso, hoje = hojeEmSaoPaulo()) {
  if (!nascimentoIso) {
    return false;
  }

  const partes = String(nascimentoIso).slice(0, 10).split('-');
  if (partes.length !== 3) {
    return false;
  }

  const mes = Number(partes[1]);
  const dia = Number(partes[2]);
  if (!mes || !dia) {
    return false;
  }

  if (mes === hoje.mes && dia === hoje.dia) {
    return true;
  }

  return mes === 2 && dia === 29 && hoje.mes === 2 && hoje.dia === 28 && !ehBissexto(hoje.ano);
}

module.exports = { FUSO_BRASIL, hojeEmSaoPaulo, ehAniversarioHoje, ehBissexto };
