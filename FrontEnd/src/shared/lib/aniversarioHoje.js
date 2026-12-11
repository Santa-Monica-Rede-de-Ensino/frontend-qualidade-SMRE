import { useContext, useEffect, useState } from 'react';
import { AuthContext } from '../../contexts/authContexto';
import { emProducao } from '../../config/fase';

const CHAVE_CONFETE = 'aniversarioConfeteTocado';
const CHAVE_FORCADO = 'aniversarioForcado';

// Armazenamento pode estar bloqueado (aba anônima): a festa não pode quebrar o cabeçalho.
function ler(armazenamento, chave) {
    try {
        return JSON.parse(armazenamento.getItem(chave));
    } catch {
        return null;
    }
}

function gravar(armazenamento, chave, valor) {
    try {
        armazenamento.setItem(chave, JSON.stringify(valor));
    } catch {
        // sem armazenamento, o confete pode repetir
    }
}

// Teste fora de produção: ?aniversario=1, lido ao carregar porque o login apaga a URL.
if (!emProducao && new URLSearchParams(window.location.search).get('aniversario') === '1') {
    gravar(sessionStorage, CHAVE_FORCADO, true);
}

const forcado = () => !emProducao && ler(sessionStorage, CHAVE_FORCADO) === true;

/** Hoje é aniversário de quem está logado? Vem da API nova; no login antigo é sempre falso. */
export function useAniversarioHoje() {
    const { user } = useContext(AuthContext) || {};
    return forcado() || user?.aniversarioHoje === true;
}

/** Confete só na primeira página da sessão: o Menu remonta a cada página. */
export function useConfeteDaSessao(ativo) {
    // O StrictMode roda o inicializador duas vezes: só o efeito marca como tocado.
    const [tocar] = useState(() => ler(sessionStorage, CHAVE_CONFETE) !== true);

    useEffect(() => {
        if (ativo && tocar) gravar(sessionStorage, CHAVE_CONFETE, true);
    }, [ativo, tocar]);

    return ativo && tocar;
}
