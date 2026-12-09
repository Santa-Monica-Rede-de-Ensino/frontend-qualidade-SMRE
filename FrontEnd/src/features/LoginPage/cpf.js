export const soDigitos = (valor) => valor.replace(/\D/g, "").slice(0, 11);

// 12345678901 -> 123.456.789-01, conforme a pessoa digita.
export const formatarCpf = (valor) => {
    const d = soDigitos(valor);
    if (d.length <= 3) return d;
    if (d.length <= 6) return `${d.slice(0, 3)}.${d.slice(3)}`;
    if (d.length <= 9) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`;
    return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
};

export const cpfCompleto = (valor) => soDigitos(valor).length === 11;
