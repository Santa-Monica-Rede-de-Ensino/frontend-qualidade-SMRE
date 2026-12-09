import { useContext } from "react";

import { AuthContext } from "./authContexto";
import { AUTH_NOVO } from "../config/auth";

// Formato que as telas antigas esperam: [{ nome, cpf }]. A API nova não devolve CPF, então no
// login novo só vem o nome e quem precisa de CPF (foto, contra-cheque) fica de fora.
export const useFuncionario = () => {
    const { user } = useContext(AuthContext);
    if (AUTH_NOVO) return user ? [{ nome: user.nome }] : null;
    return JSON.parse(localStorage.getItem("user"));
};
