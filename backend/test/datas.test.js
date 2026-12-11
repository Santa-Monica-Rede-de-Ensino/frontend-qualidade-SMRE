const { hojeEmSaoPaulo, ehAniversarioHoje, ehBissexto } = require('../src/lib/datas');

describe('datas', () => {
  it('calcula o dia no fuso de São Paulo, não no fuso do servidor', () => {
    // 02:30 UTC do dia 10 ainda é 23:30 do dia 09 em São Paulo
    expect(hojeEmSaoPaulo(new Date('2026-12-10T02:30:00Z'))).toEqual({ ano: 2026, mes: 12, dia: 9 });
    // 03:30 UTC já é 00:30 do dia 10 em São Paulo
    expect(hojeEmSaoPaulo(new Date('2026-12-10T03:30:00Z'))).toEqual({ ano: 2026, mes: 12, dia: 10 });
  });

  it('reconhece o mesmo dia e mês', () => {
    expect(ehAniversarioHoje('1990-12-10', { ano: 2026, mes: 12, dia: 10 })).toBe(true);
    expect(ehAniversarioHoje('2009-02-12', { ano: 2026, mes: 2, dia: 12 })).toBe(true);
  });

  it('recusa quando o dia ou o mês não batem', () => {
    expect(ehAniversarioHoje('1990-12-10', { ano: 2026, mes: 12, dia: 11 })).toBe(false);
    expect(ehAniversarioHoje('1990-11-10', { ano: 2026, mes: 12, dia: 10 })).toBe(false);
  });

  it('trata nascimento ausente ou inválido como não-aniversário', () => {
    expect(ehAniversarioHoje(null, { ano: 2026, mes: 12, dia: 10 })).toBe(false);
    expect(ehAniversarioHoje(undefined, { ano: 2026, mes: 12, dia: 10 })).toBe(false);
    expect(ehAniversarioHoje('', { ano: 2026, mes: 12, dia: 10 })).toBe(false);
    expect(ehAniversarioHoje('sem-data', { ano: 2026, mes: 12, dia: 10 })).toBe(false);
  });

  it('aceita data com hora, usando só a parte civil', () => {
    expect(ehAniversarioHoje('1990-12-10T00:00:00.000Z', { ano: 2026, mes: 12, dia: 10 })).toBe(true);
  });

  it('quem nasceu em 29/02 recebe em 29/02 em ano bissexto', () => {
    expect(ehAniversarioHoje('2000-02-29', { ano: 2028, mes: 2, dia: 29 })).toBe(true);
  });

  it('quem nasceu em 29/02 recebe em 28/02 quando o ano não é bissexto', () => {
    expect(ehAniversarioHoje('2000-02-29', { ano: 2026, mes: 2, dia: 28 })).toBe(true);
  });

  it('quem nasceu em 29/02 não recebe em 28/02 de ano bissexto', () => {
    expect(ehAniversarioHoje('2000-02-29', { ano: 2028, mes: 2, dia: 28 })).toBe(false);
  });

  it('quem nasceu em 29/02 não recebe em 01/03 de ano não bissexto', () => {
    expect(ehAniversarioHoje('2000-02-29', { ano: 2026, mes: 3, dia: 1 })).toBe(false);
  });

  it('reconhece anos bissextos, incluindo as regras de 100 e 400', () => {
    expect(ehBissexto(2024)).toBe(true);
    expect(ehBissexto(2026)).toBe(false);
    expect(ehBissexto(2000)).toBe(true);
    expect(ehBissexto(2100)).toBe(false);
  });
});
