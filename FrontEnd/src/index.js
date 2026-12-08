import React from "react";
import ReactDOM from "react-dom/client";
import "./index.css";
import "bootstrap/dist/css/bootstrap.min.css";
import reportWebVitals from "./reportWebVitals";

// require no ternário comparando process.env direto: o webpack descarta o ramo não usado e a build
// do tutorial não leva o Portal. Com uma variável no meio, ele não descarta.
const Raiz = process.env.REACT_APP_ALVO === "tutorial-termo"
  ? require("./features/Guia/TutorialTermo").default
  : process.env.REACT_APP_ALVO === "tutorial-helpdesk"
    ? require("./features/Guia/TutorialHelpdesk").default
    : process.env.REACT_APP_ALVO === "tutorial-analise-desligamento"
      ? require("./features/Guia/TutorialAnaliseDesligamento").default
      : process.env.REACT_APP_ALVO === "tutorial-consulta-tickets"
        ? require("./features/Guia/TutorialConsultaTickets").default
        : require("./App").default;

const root = ReactDOM.createRoot(document.getElementById("root"));
root.render(
  <React.StrictMode>
    <Raiz />
  </React.StrictMode>
);

reportWebVitals();
