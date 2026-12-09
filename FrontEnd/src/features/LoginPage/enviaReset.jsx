import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "react-toastify";

import { enviar_reset } from "../../services/api";
import TelaVidro from "./TelaVidro";
import "./styles.css";

const EnviaReset = () => {
    const navigate = useNavigate();
    const [cpf, setCPF] = useState("");

    const handleSubmit = async (e) => {
        e.preventDefault();
        try {
            await enviar_reset(cpf);
        } catch {
            toast.error("Não foi possível enviar agora. Tente de novo em instantes.");
            return;
        }
        toast.success("Senha enviada para seu email cadastrado");
        navigate("/login");
    };

    return (
        <TelaVidro onSubmit={handleSubmit} rodape={<Link to="/login">Voltar para o login</Link>}>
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
                    onChange={(e) => setCPF(e.target.value)}
                />
            </div>
            <button type="submit" className="lv-botao">Enviar senha</button>
        </TelaVidro>
    );
};

export default EnviaReset;
