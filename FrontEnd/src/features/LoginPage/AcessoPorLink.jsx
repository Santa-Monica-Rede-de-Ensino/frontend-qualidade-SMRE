import React from "react";
import { useSearchParams } from "react-router-dom";

import PedirLink from "./PedirLink";
import DefinirSenha from "./DefinirSenha";

// Mesma rota para pedir o link e para usá-lo: o e-mail aponta para /<modo>?token=...
const AcessoPorLink = ({ modo }) => {
    const [params] = useSearchParams();
    const token = params.get("token");

    return token ? <DefinirSenha modo={modo} token={token} /> : <PedirLink modo={modo} />;
};

export default AcessoPorLink;
