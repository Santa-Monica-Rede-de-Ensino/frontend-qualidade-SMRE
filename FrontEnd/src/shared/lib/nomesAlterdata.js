import { GRUPOS_CARGO, GRUPO_POR_CARGO_ID } from "./cargosAgrupados";

// Código de filial vem com tamanhos diferentes ('0001', '00010'); compara-se pelo número.
const NOMES_FILIAIS = { 1: "Seropédica", 10: "Central Administrativa" };

const MINUSCULAS = new Set(["a", "à", "o", "e", "da", "das", "de", "do", "dos", "em", "com", "na", "no"]);

const SIGLAS = new Set([
    "TI", "RH", "ASG", "DGP", "MKT", "PCM", "CSC", "I", "II", "III", "IV", "V",
    "N.I", "N.II", "N.III", "N.IV", "N.V", "NII", "NIII", "PL", "OG",
]);

const ACENTOS = {
    AUXILIAR: "Auxiliar", AVALIACOES: "Avaliações", BIBLIOTECARIA: "Bibliotecária",
    BIBLIOTECARIO: "Bibliotecário", BILINGUE: "Bilíngue", CIENCIAS: "Ciências",
    COMPUTACAO: "Computação", COMUNICACAO: "Comunicação", COORDENACAO: "Coordenação",
    EDITORACAO: "Editoração", EDUCACAO: "Educação", ELETRONICA: "Eletrônica",
    ELETRONICOS: "Eletrônicos", ESTAGIARIO: "Estagiário", ESTRATEGICO: "Estratégico",
    FISICA: "Física", INFORMACAO: "Informação", INFORMATICA: "Informática",
    INSPECAO: "Inspeção", MANUTENCAO: "Manutenção", MATEMATICA: "Matemática",
    MECANICO: "Mecânico", NATACAO: "Natação", NUTRICAO: "Nutrição", ORIENTACAO: "Orientação",
    PEDAGOGICA: "Pedagógica", PEDAGOGICO: "Pedagógico", PRIMARIA: "Primária",
    PRIMARIO: "Primário", RECEPCAO: "Recepção", REFRIGERACAO: "Refrigeração",
    SECRETARIO: "Secretário", SEROPEDICA: "Seropédica", TECNICA: "Técnica",
    TECNICO: "Técnico", "T.I": "TI", JR: "Jr.", SR: "Sr.", INGLES: "Inglês",
    PORTUGUES: "Português", AUDIO: "Áudio", HISTORIA: "História", MUSICA: "Música",
    QUIMICA: "Química", ARTISTICA: "Artística", LOGISTICA: "Logística", SERVICOS: "Serviços",
    MEDIO: "Médio", ANALITICO: "Analítico", GRAFICO: "Gráfico", ADMNISTRATIVO: "Administrativo", IGUACU: "Iguaçu",
};

// Terminações sem acento que sempre levam acento em português (MANUTENCAO, SUPERVISAO, ACOES).
const TERMINACOES = [["COES", "ções"], ["CAO", "ção"], ["SOES", "sões"], ["SAO", "são"]];

const capitalizar = (texto) => texto.charAt(0).toUpperCase() + texto.slice(1);

function formatarPalavra(token, primeira) {
    const chave = token.toUpperCase();
    if (ACENTOS[chave]) return ACENTOS[chave];
    for (const [fim, troca] of TERMINACOES) {
        if (chave.length > fim.length + 2 && chave.endsWith(fim)) {
            return capitalizar(chave.slice(0, -fim.length).toLowerCase()) + troca;
        }
    }
    if (SIGLAS.has(chave)) return chave;
    const minuscula = token.toLowerCase();
    if (!primeira && MINUSCULAS.has(minuscula)) return minuscula;
    return capitalizar(minuscula);
}

/** Recebe o nome como a Alterdata entrega e devolve o texto para a tela. Vazio devolve "". */
export function formatarNome(nome) {
    if (!nome) return "";
    const limpo = nome.trim().replace(/\s+/g, " ");
    if (ACENTOS[limpo.toUpperCase()]) return ACENTOS[limpo.toUpperCase()];

    // Separadores (espaço, barra, parênteses) ficam como estão.
    let primeira = true;
    return limpo
        .split(/(\s+|[/()])/)
        .map((pedaco) => {
            if (!pedaco || /^(\s+|[/()])$/.test(pedaco)) return pedaco;
            const chave = pedaco.toUpperCase();
            const inteira = ACENTOS[chave] || SIGLAS.has(chave);
            const saida = inteira
                ? formatarPalavra(pedaco, primeira)
                : pedaco
                      .split(".")
                      .map((parte, i) => (parte ? formatarPalavra(parte, primeira && i === 0) : parte))
                      .join(".");
            primeira = false;
            return saida;
        })
        .join("");
}

/** Filial pelo número do código; sem nome fixo, formata o nome recebido. */
export function nomeFilial(codigo, nome) {
    const numero = Number.parseInt(codigo, 10);
    return NOMES_FILIAIS[numero] || formatarNome(nome);
}

/**
 * Agrupa cargos da Alterdata (ex.: Analista de Sistemas I, II e III) num grupo só.
 * Id desconhecido (cargo novo na Alterdata) cai no nome formatado, sem família.
 */
export function cargoAgrupado(cargoId, nome) {
    const grupo = GRUPOS_CARGO[GRUPO_POR_CARGO_ID[cargoId]];
    if (!grupo) return { nome: formatarNome(nome), familia: null };
    return { nome: grupo[0], familia: grupo[1] };
}

/**
 * Opções dos três seletores a partir do retorno de /referencias.
 * Grupo de cargo guarda todos os cargoIds, pois a regra de visibilidade da API é por cargoId.
 */
export function opcoesFiliais(filiais) {
    return filiais
        .map((f) => ({ id: f.codigo, nome: nomeFilial(f.codigo, f.nome) }))
        .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}

export function opcoesDepartamentos(departamentos) {
    return departamentos
        .map((d) => ({ id: d.id, nome: formatarNome(d.nome) }))
        .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}

export function opcoesCargos(cargos) {
    const porNome = new Map();
    for (const cargo of cargos) {
        const { nome, familia } = cargoAgrupado(cargo.id, cargo.nome);
        if (!porNome.has(nome)) porNome.set(nome, { nome, familia, cargoIds: [] });
        porNome.get(nome).cargoIds.push(cargo.id);
    }
    return [...porNome.values()].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}
