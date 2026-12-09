import React, { useContext, useState } from "react";
import { Navigate } from "react-router-dom";

import { AuthContext } from "../../contexts/auth";
import { mensagemDeErro } from "../../services/apiPortal";
import TelaVidro from "./TelaVidro";
import "./styles.css";

const EscolherFilial = () => {
    const { vinculos, precisaFilial, escolherFilial, logout, loading } = useContext(AuthContext);
    const [escolhendo, setEscolhendo] = useState("");
    const [erro, setErro] = useState("");

    if (loading) return null;
    if (!precisaFilial) return <Navigate to="/login" replace />;

    const escolher = async (empresa) => {
        setErro("");
        setEscolhendo(empresa);
        try {
            await escolherFilial(empresa);
        } catch (error) {
            setErro(mensagemDeErro(error));
            setEscolhendo("");
        }
    };

    return (
        <TelaVidro
            onSubmit={(e) => e.preventDefault()}
            rodape={<button type="button" className="lv-link" onClick={logout}>Sair</button>}
        >
            <p className="lv-aviso">Você tem mais de um vínculo. Em qual unidade quer entrar?</p>
            {vinculos.map((v) => (
                <button
                    key={v.empresa}
                    type="button"
                    className="lv-opcao"
                    disabled={!!escolhendo}
                    onClick={() => escolher(v.empresa)}
                >
                    <strong>{v.nomeFilial}</strong>
                    <span>{v.cargo?.nome}</span>
                </button>
            ))}
            {erro && <p className="lv-erro" role="alert">{erro}</p>}
        </TelaVidro>
    );
};

export default EscolherFilial;
