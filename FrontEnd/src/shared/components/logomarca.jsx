import React from 'react';
import {Link} from 'react-router-dom'

import './components.css';

import LogoNova from '../../img/logomarca.png'


const LogoMarca =()=> {

    return(
        <div className='LogoNova'>
         <img src={LogoNova} alt="" />
        </div>
    )

}



export default LogoMarca;
