import {
    cargoAgrupado,
    formatarNome,
    nomeFilial,
    opcoesCargos,
    opcoesDepartamentos,
    opcoesFiliais,
} from "./nomesAlterdata";

describe("formatarNome", () => {
    it.each([
        ["ANALISTA DE SISTEMAS II", "Analista de Sistemas II"],
        ["TECNOLOGIA DA INFORMACAO", "Tecnologia da Informação"],
        ["COORDENACAO PEDAGOGICA", "Coordenação Pedagógica"],
        ["AUXILIAR DE MANUTENCAO", "Auxiliar de Manutenção"],
        ["SUPERVISAO ADMINISTRATIVA", "Supervisão Administrativa"],
        ["PROFESSOR DE EDUCACAO FISICA", "Professor de Educação Física"],
        ["ANALISTA DE RH (N.III)", "Analista de RH (N.III)"],
        ["  T.I  ", "TI"],
        ["", ""],
        [null, ""],
    ])("%s -> %s", (entrada, saida) => {
        expect(formatarNome(entrada)).toBe(saida);
    });
});

describe("nomeFilial", () => {
    it("usa o nome fixo pelo número do código, qualquer tamanho", () => {
        expect(nomeFilial("0001", "SEROPEDICA")).toBe("Seropédica");
        expect(nomeFilial("00010", "CENTRO ADMINISTRATIVO")).toBe("Central Administrativa");
    });
    it("sem nome fixo, formata o nome recebido", () => {
        expect(nomeFilial("00023", "NOVA IGUACU")).toBe("Nova Iguaçu");
    });
});

describe("cargoAgrupado", () => {
    const ID_ANALISTA_SISTEMAS_II = "ZZZG7E241310012307D05BE790D44D8766";

    it("junta os níveis do mesmo cargo no mesmo grupo", () => {
        const grupo = cargoAgrupado(ID_ANALISTA_SISTEMAS_II, "ANALISTA DE SISTEMAS II");
        expect(grupo.nome).toBe("Analista de Sistemas");
        expect(grupo.familia).toBeTruthy();
    });
    it("id desconhecido devolve o nome formatado, sem família", () => {
        expect(cargoAgrupado("novo", "AUXILIAR DE MANUTENCAO")).toEqual({
            nome: "Auxiliar de Manutenção",
            familia: null,
        });
    });
});

describe("opções dos seletores", () => {
    it("junta cargoIds do mesmo grupo e mantém ordem alfabética", () => {
        const opcoes = opcoesCargos([
            { id: "ZZZG7E241310012307D05BE790D44D8766", nome: "ANALISTA DE SISTEMAS II" },
            { id: "id-novo-1", nome: "ZELADOR" },
            { id: "id-novo-2", nome: "ASG" },
        ]);
        expect(opcoes.map((o) => o.nome)).toEqual(["Analista de Sistemas", "ASG", "Zelador"]);
        expect(opcoes[0].cargoIds).toEqual(["ZZZG7E241310012307D05BE790D44D8766"]);
    });
    it("filiais e departamentos saem com nome padronizado", () => {
        expect(opcoesFiliais([{ codigo: "00010", nome: "Centro Administrativo" }])).toEqual([
            { id: "00010", nome: "Central Administrativa" },
        ]);
        expect(opcoesDepartamentos([{ id: 88, nome: "TECNOLOGIA DA INFORMACAO" }])).toEqual([
            { id: 88, nome: "Tecnologia da Informação" },
        ]);
    });
});
