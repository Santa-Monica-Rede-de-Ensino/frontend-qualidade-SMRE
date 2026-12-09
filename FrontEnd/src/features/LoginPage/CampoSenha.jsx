import React, { useState } from "react";

const CampoSenha = ({ placeholder = "Senha", autoComplete = "current-password", name = "password", ...resto }) => {
    const [mostrar, setMostrar] = useState(false);

    return (
        <div className="lv-caixa">
            <input
                className="lv-campo"
                type={mostrar ? "text" : "password"}
                autoComplete={autoComplete}
                name={name}
                placeholder={placeholder}
                aria-label={placeholder}
                {...resto}
            />
            <button
                className="lv-olho"
                type="button"
                aria-label={mostrar ? "Esconder senha" : "Mostrar senha"}
                aria-pressed={mostrar}
                onClick={() => setMostrar(!mostrar)}
            >
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
                    <circle cx="12" cy="12" r="3" />
                    {/* Olho riscado = senha escondida */}
                    {!mostrar && <line x1="3" y1="3" x2="21" y2="21" />}
                </svg>
            </button>
        </div>
    );
};

export default CampoSenha;
