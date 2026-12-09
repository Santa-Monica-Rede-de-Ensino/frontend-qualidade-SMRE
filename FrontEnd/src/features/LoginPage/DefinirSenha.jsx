import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "react-toastify";

import {
    definirSenhaPrimeiroAcesso,
    redefinirSenha,
    codigoDoErro,
    mensagemDeErro,
    detalhesDoErro,
} from "../../services/apiPortal";
import TelaVidro from "./TelaVidro";
import CampoSenha from "./CampoSenha";
import "./styles.css";

const TEXTOS = {
    "primeiro-acesso": {
        aviso: "Crie a senha do seu primeiro acesso.",
        pedirOutro: "/primeiro-acesso",
        chamar: definirSenhaPrimeiroAcesso,
        sucesso: "Senha criada. Faça login.",
    },
    recuperacao: {
        aviso: "Escolha uma nova senha.",
        pedirOutro: "/recuperacao",
        chamar: redefinirSenha,
        sucesso: "Senha redefinida. Faça login.",
    },
};

const DefinirSenha = ({ modo, token }) => {
    const { aviso, pedirOutro, chamar, sucesso } = TEXTOS[modo];
    const navigate = useNavigate();

    const [senha, setSenha] = useState("");
    const [confirmacao, setConfirmacao] = useState("");
    const [enviando, setEnviando] = useState(false);
    const [erro, setErro] = useState("");
    const [linkRuim, setLinkRuim] = useState(false);

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!senha) return setErro("Informe a senha.");
        if (senha !== confirmacao) return setErro("As senhas não são iguais.");

        setErro("");
        setEnviando(true);
        try {
            await chamar(token, senha);
            toast.success(sucesso);
            navigate("/login");
        } catch (error) {
            const codigo = codigoDoErro(error);
            if (codigo === "LINK_INVALIDO" || codigo === "SENHA_JA_DEFINIDA") setLinkRuim(true);
            setErro([mensagemDeErro(error), ...detalhesDoErro(error)].join(" "));
            setEnviando(false);
        }
    };

    if (linkRuim) {
        return (
            <TelaVidro onSubmit={(e) => e.preventDefault()} rodape={<Link to="/login">Voltar para o login</Link>}>
                <p className="lv-erro" role="alert">{erro}</p>
                <Link className="lv-botao lv-botao-link" to={pedirOutro}>Pedir novo link</Link>
            </TelaVidro>
        );
    }

    return (
        <TelaVidro onSubmit={handleSubmit} rodape={<Link to="/login">Voltar para o login</Link>}>
            <p className="lv-aviso">{aviso}</p>
            <CampoSenha
                name="nova-senha"
                placeholder="Nova senha"
                autoComplete="new-password"
                value={senha}
                onChange={(e) => setSenha(e.target.value)}
            />
            <CampoSenha
                name="confirmar-senha"
                placeholder="Repita a senha"
                autoComplete="new-password"
                value={confirmacao}
                onChange={(e) => setConfirmacao(e.target.value)}
            />
            {erro && <p className="lv-erro" role="alert">{erro}</p>}
            <button type="submit" className="lv-botao" disabled={enviando}>
                {enviando ? "Salvando…" : "Salvar senha"}
            </button>
        </TelaVidro>
    );
};

export default DefinirSenha;
