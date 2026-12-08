import React, { Children, useContext } from "react";

import {
    HashRouter as Router,
    Route,
    Routes,
    Navigate,
    useParams,
    useLocation
} from "react-router-dom";

import LoginPage from './features/login';
import ChatButton from './features/chat/ChatButton';
import HomePage from './features/inicio/index.jsx';
import EnviaReset from './features/login/enviaReset.jsx';
import ResetSenha from './features/login/resetsenha.jsx';
import UploadCC from './features/documentos/uploadCC.jsx';
import UploadGPT from './features/documentos/uploadGPT.jsx';
import ContaDocs from './features/documentos/contaDocs.jsx';
import ListaDocs from "./features/documentos/listaDocs";
import Qualidade from "./features/qualidade/qualidade";
import UploadGPTFotos from "./features/documentos/uploadGPTFotos.jsx";
import ContraCheque from "./features/inicio/contra_cheque.jsx";
import Ramais from "./features/ramais/ramais.jsx";
import Aniversariantes from "./features/aniversariantes/aniversariantes.jsx";
import EmConstrucao from "./features/em-construcao/emConstrucao.jsx";
import Guia from "./features/guia/guia.jsx";
import { emProducao } from "./shared/config/fase";

import { ToastContainer } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";

import { AuthProvider, AuthContext } from "./shared/auth/auth";

const AppContent = () => {
    const location = useLocation();

    const Private = ({ children }) => {
        const { authenticated, loading } = useContext(AuthContext);

        if (loading) {
            return <div className="loading">Carregando...</div>;
        }
        if (!authenticated) {
            return <Navigate to="/login" />
        }
        return children;
    }

    return (
        <AuthProvider>
            <Routes>
                <Route exact path="/login" element={<LoginPage />} />
                <Route exact path="/enviaReset" element={<EnviaReset />} />
                <Route exact path="/" element={<Private><HomePage /></Private>} />
                <Route exact path="/uploadCC" element={<Private><UploadCC /></Private>} />
                <Route exact path="/uploadGPT" element={<Private><UploadGPT /></Private>} />
                <Route exact path="/contaDocs" element={<Private><ContaDocs /></Private>} />
                <Route exact path="/listaDocs" element={<Private><ListaDocs /></Private>} />
                <Route exact path="/resetSenha/:token" element={<ResetSenha />} />
                <Route exact path="/qualidade" element={<Private><Qualidade /></Private>} />
                <Route exact path="/contraCheque" element={<Private><ContraCheque /></Private>} />
                <Route exact path="/uploadGPTFotos" element={<Private><UploadGPTFotos /></Private>} />
                <Route exact path="/ramais" element={<Private><Ramais /></Private>} />
                <Route exact path="/aniversariantes" element={<Private><Aniversariantes /></Private>} />
                <Route exact path="/emConstrucao" element={<Private><EmConstrucao /></Private>} />
                <Route exact path="/guia" element={<Private><Guia /></Private>} />

            </Routes>
            <ToastContainer />
            {location.pathname !== "/login" && !emProducao && <ChatButton />}
        </AuthProvider>
    )
}

const AppRoutes = () => {
    return (
        <Router>
            <AppContent />
        </Router>
    )
}

export default AppRoutes;