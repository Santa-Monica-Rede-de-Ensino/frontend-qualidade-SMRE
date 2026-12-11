import React, { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";

import { AuthContext } from "./authContexto";
import {
    entrar,
    sair,
    renovarSessao,
    listarVinculos,
    escolherFilial as apiEscolherFilial,
    dadosFuncionais,
    definirAccessToken,
    definirAoPerderSessao,
    codigoDoErro,
} from "../services/apiPortal";

// As telas legadas (contra-cheque, foto, upload) falam com o backportal antigo e precisam do CPF;
// a API nova não devolve CPF no perfil. Guardamos o CPF digitado no login apenas na sessão da aba.
export const CHAVE_CPF = "portal_cpf";

// Estados da sessão: sem sessão, sessão sem Filial escolhida, sessão completa.
export const AuthProviderNovo = ({ children }) => {
    const navigate = useNavigate();

    const [user, setUser] = useState(null);
    const [cpf, setCpf] = useState(() => sessionStorage.getItem(CHAVE_CPF) || null);
    const [vinculos, setVinculos] = useState([]);
    const [precisaFilial, setPrecisaFilial] = useState(false);
    const [loading, setLoading] = useState(true);

    const limparSessao = useCallback(() => {
        definirAccessToken(null);
        sessionStorage.removeItem(CHAVE_CPF);
        setCpf(null);
        setUser(null);
        setVinculos([]);
        setPrecisaFilial(false);
    }, []);

    const fixarFilial = useCallback(async (empresa) => {
        const { data } = await apiEscolherFilial(empresa);
        definirAccessToken(data.accessToken);
        const perfil = await dadosFuncionais();
        setUser(perfil.data);
        setPrecisaFilial(false);
    }, []);

    // Devolve "ok" (sessão completa) ou "filial" (falta escolher). Outros erros sobem.
    const carregarPerfil = useCallback(async () => {
        try {
            const { data } = await dadosFuncionais();
            setUser(data);
            setPrecisaFilial(false);
            return "ok";
        } catch (error) {
            if (codigoDoErro(error) !== "FILIAL_NAO_ESCOLHIDA") throw error;
        }

        const { data } = await listarVinculos();
        // Uma Filial só: não faz sentido perguntar.
        if (data.vinculos.length === 1) {
            await fixarFilial(data.vinculos[0].empresa);
            return "ok";
        }
        setVinculos(data.vinculos);
        setPrecisaFilial(true);
        return "filial";
    }, [fixarFilial]);

    useEffect(() => {
        definirAoPerderSessao(() => {
            limparSessao();
            navigate("/login");
        });
    }, [limparSessao, navigate]);

    // Reabrir a aba: o cookie de refresh devolve a sessão sem pedir senha de novo.
    useEffect(() => {
        let ativo = true;
        (async () => {
            try {
                const { accessToken } = await renovarSessao();
                definirAccessToken(accessToken);
                await carregarPerfil();
            } catch {
                if (ativo) limparSessao();
            } finally {
                if (ativo) setLoading(false);
            }
        })();
        return () => {
            ativo = false;
        };
    }, [carregarPerfil, limparSessao]);

    // Lança o erro da API: a tela decide a mensagem.
    const login = async (cpfDigitado, senha) => {
        const { data } = await entrar(cpfDigitado, senha);
        definirAccessToken(data.accessToken);
        sessionStorage.setItem(CHAVE_CPF, cpfDigitado);
        setCpf(cpfDigitado);
        try {
            const etapa = await carregarPerfil();
            navigate(etapa === "ok" ? "/" : "/filial");
        } catch (error) {
            limparSessao();
            throw error;
        }
    };

    const escolherFilial = async (empresa) => {
        await fixarFilial(empresa);
        navigate("/");
    };

    const logout = async () => {
        try {
            await sair();
        } catch {
            // Sem rede o cookie fica até expirar, mas a sessão local acaba do mesmo jeito.
        }
        limparSessao();
        navigate("/login");
    };

    return (
        <AuthContext.Provider
            value={{
                authenticated: !!user,
                user,
                cpf,
                loading,
                login,
                logout,
                vinculos,
                precisaFilial,
                escolherFilial,
            }}
        >
            {children}
        </AuthContext.Provider>
    );
};
