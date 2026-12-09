import React, { useState } from "react";
import { Link } from "react-router-dom";

import { pedirPrimeiroAcesso, pedirRecuperacao, mensagemDeErro } from "../../services/apiPortal";
import TelaVidro from "./TelaVidro";
import { formatarCpf, cpfCompleto, soDigitos } from "./cpf";
import "./styles.css";

const TEXTOS = {
    "primeiro-acesso": { botao: "Receber link", chamar: pedirPrimeiroAcesso },
    recuperacao: { botao: "Enviar link", chamar: pedirRecuperacao },
};

// A API responde igual exista o CPF ou não; por isso a tela também não confirma nada além do envio.
const PedirLink = ({ modo }) => {
    const { botao, chamar } = TEXTOS[modo];

    const [cpf, setCPF] = useState("");
    const [enviando, setEnviando] = useState(false);
    const [erro, setErro] = useState("");
    const [enviado, setEnviado] = useState(false);

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!cpfCompleto(cpf)) return setErro("Informe os 11 números do CPF.");

        setErro("");
        setEnviando(true);
        try {
            await chamar(soDigitos(cpf));
            setEnviado(true);
        } catch (error) {
            setErro(mensagemDeErro(error));
        } finally {
            setEnviando(false);
        }
    };

    if (enviado) {
        return (
            <TelaVidro onSubmit={(e) => e.preventDefault()} rodape={<Link to="/login">Voltar para o login</Link>}>
                <p className="lv-aviso" role="status">
                    Se o CPF estiver correto, enviamos um link para o e-mail cadastrado.
                    O link vale por 30 minutos e só pode ser usado uma vez.
                </p>
            </TelaVidro>
        );
    }

    return (
        <TelaVidro onSubmit={handleSubmit} rodape={<Link to="/login">Voltar para o login</Link>}>
            <p className="lv-aviso">
                {modo === "primeiro-acesso"
                    ? "Informe seu CPF. Enviamos um link para criar sua senha no e-mail cadastrado no RH."
                    : "Informe seu CPF. Enviamos um link para criar uma nova senha."}
            </p>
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
                    onChange={(e) => setCPF(formatarCpf(e.target.value))}
                />
            </div>
            {erro && <p className="lv-erro" role="alert">{erro}</p>}
            <button type="submit" className="lv-botao" disabled={enviando}>
                {enviando ? "Enviando…" : botao}
            </button>
        </TelaVidro>
    );
};

export default PedirLink;
