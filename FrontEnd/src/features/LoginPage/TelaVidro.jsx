import React from "react";

import "./TelaVidro.css";
import logo from "../../img/logo-branco.png";

const TelaVidro = ({ onSubmit, rodape, children }) => (
    <div className="lv-tela">
        <svg className="lv-folhas" viewBox="0 0 0.56 1" aria-hidden="true">
            <path d="M0 1.02 V.89 A.2 .2 0 0 1 .2 .69 V1.02Z" fill="#fff" fillOpacity=".055" />
            <path d="M.2 1.02 V.704 A.2 .2 0 0 1 .4 .504 V1.02Z" fill="#fff" fillOpacity=".078" />
            <path d="M.4 1.02 V.518 A.2 .2 0 0 1 .6 .318 V1.02Z" fill="#fff" fillOpacity=".11" />
        </svg>

        <div className="lv-conjunto">
            <div className="lv-luz lv-luz-1" aria-hidden="true" />
            <div className="lv-luz lv-luz-2" aria-hidden="true" />

            <form className="lv-cartao" onSubmit={onSubmit}>
                <div className="lv-topo">
                    <img className="lv-logo" src={logo} alt="Santa Mônica Rede de Ensino" />
                    <h1 className="lv-titulo">Portal do Colaborador</h1>
                </div>
                <div className="lv-corpo">{children}</div>
                <p className="lv-rodape">{rodape}</p>
            </form>
        </div>
    </div>
);

export default TelaVidro;
