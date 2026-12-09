import React, { useState, useContext } from "react";
import { Link, Navigate } from "react-router-dom";

import { AuthContext } from "../../contexts/auth";
import { AUTH_NOVO } from "../../config/auth";
import { mensagemDeErro } from "../../services/apiPortal";
import TelaVidro from "./TelaVidro";
import CampoSenha from "./CampoSenha";
import { formatarCpf, cpfCompleto, soDigitos } from "./cpf";
import "./styles.css";

const LINK_PRIMEIRO_ACESSO = AUTH_NOVO ? "/primeiro-acesso" : "/enviaReset";
const LINK_ESQUECI = AUTH_NOVO ? "/recuperacao" : "/enviaReset";

const LoginPage = () => {
    const { login, authenticated } = useContext(AuthContext);

    const [cpf, setCPF] = useState("");
    const [password, setPassword] = useState("");
    const [enviando, setEnviando] = useState(false);
    const [erro, setErro] = useState("");

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!AUTH_NOVO) {
            login(cpf, password);
            return;
        }

        if (!cpfCompleto(cpf)) return setErro("Informe os 11 números do CPF.");
        if (!password) return setErro("Informe a senha.");

        setErro("");
        setEnviando(true);
        try {
            await login(soDigitos(cpf), password);
        } catch (error) {
            setErro(mensagemDeErro(error));
            setEnviando(false);
        }
    };

    if (AUTH_NOVO && authenticated) return <Navigate to="/" replace />;

    return (
        <TelaVidro
            onSubmit={handleSubmit}
            rodape={<>Primeiro acesso? <Link to={LINK_PRIMEIRO_ACESSO}>Faça seu cadastro</Link></>}
        >
            <div className="lv-caixa">
                <input
                    className="lv-campo"
                    type="text"
                    inputMode="numeric"
                    autoComplete="username"
                    name="cpf"
                    placeholder="CPF"
                    aria-label="CPF"
                    value={cpf}
                    onChange={(e) => setCPF(AUTH_NOVO ? formatarCpf(e.target.value) : e.target.value)}
                />
            </div>
            <CampoSenha value={password} onChange={(e) => setPassword(e.target.value)} />

            {erro && <p className="lv-erro" role="alert">{erro}</p>}

            <div className="lv-esqueci">
                <Link to={LINK_ESQUECI}>Esqueci minha senha</Link>
            </div>

            <button type="submit" className="lv-botao" disabled={enviando}>
                {enviando ? "Entrando…" : "Entrar"}
            </button>
        </TelaVidro>
    );
};

export default LoginPage;
