import { useContext } from "react";

import { AuthContext } from "./authContexto";
import { AUTH_NOVO } from "../config/auth";

// Formato que as telas antigas esperam: [{ nome, cpf }]. No login novo a API não devolve CPF,
// então ele vem do que foi digitado no login (guardado na sessão da aba) para as telas que
// chamam o backportal antigo: contra-cheque, foto e upload.
const CHAVE_CPF = "portal_cpf";

export const useFuncionario = () => {
    const { user, cpf } = useContext(AuthContext);
    if (AUTH_NOVO) {
        if (!user) return null;
        const documento = cpf || sessionStorage.getItem(CHAVE_CPF) || undefined;
        return [{ nome: user.nome, cpf: documento }];
    }
    return JSON.parse(localStorage.getItem("user"));
};
