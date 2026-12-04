import React from 'react';
import {GPS_MAX_ACCURACY_METRES,GPS_MAX_AGE_MS} from './location-gate.mjs';
import type {LocationGateState} from './useLocationGate';
import './LocationGateStatus.css';

type Props={state:LocationGateState;onStart:()=>void;onStop:()=>void;onRefresh?:()=>void};
export function locationGateMessage(state:LocationGateState):{title:string;detail:string}{
 const precision=state.accuracyMetres===null?'':`Precisión estimada: ±${Math.ceil(state.accuracyMetres)} m. `;
 switch(state.status){
  case 'ready':return {title:'Ubicación lista',detail:precision+'Ya puedes calcular una ruta.'};
  case 'watching':return {title:'Esperando ubicación',detail:'Mantén la ubicación del móvil activada y busca una zona con mejor recepción.'};
  case 'inaccurate':return {title:'Ubicación imprecisa',detail:precision+`Se necesitan ${GPS_MAX_ACCURACY_METRES} m o menos para calcular la ruta. Activa la ubicación precisa en los permisos y busca una zona con mejor recepción.`};
  case 'stale':return {title:'Ubicación antigua',detail:`La última ubicación supera los ${GPS_MAX_AGE_MS/1000} segundos. Esperando una actualización antes de calcular.`};
  case 'denied':return {title:'Permiso de ubicación denegado',detail:'Permite la ubicación precisa en los ajustes de la aplicación o del navegador y vuelve a comprobar el GPS.'};
  case 'timeout':return {title:'Sin ubicación a tiempo',detail:'Todavía no hay una ubicación válida. Busca una zona con mejor recepción o vuelve a comprobar el GPS.'};
  case 'unavailable':return {title:'Ubicación no disponible',detail:'Comprueba que la ubicación del dispositivo esté activada y vuelve a intentarlo.'};
  case 'invalid':return {title:'Ubicación no válida',detail:'El dispositivo no ha proporcionado una ubicación que permita calcular la ruta. Vuelve a comprobar el GPS.'};
  default:return {title:'GPS pendiente',detail:'Comprueba tu ubicación para habilitar el cálculo de rutas.'};
 }
}

export default function LocationGateStatus({state,onStart,onStop,onRefresh}:Props){
 const message=locationGateMessage(state);
 return <section className="locationGateStatus" role="region" aria-label="Estado GPS para rutas" data-gps-status={state.status} data-gps-ready={String(state.ready)}>
  <p role="status" aria-live="polite" aria-atomic="true"><strong>{message.title}</strong><span>{message.detail}</span></p>
  <p className="muted">Todas las rutas requieren una ubicación de los últimos {GPS_MAX_AGE_MS/1000} segundos y una precisión estimada de {GPS_MAX_ACCURACY_METRES} m o menos, también con un origen escrito.</p>
  <div className="locationGateActions">
   {!state.tracking&&<button type="button" onClick={onStart}>Comprobar GPS</button>}
   {state.tracking&&onRefresh&&<button type="button" onClick={onRefresh}>Reintentar GPS</button>}
   {state.tracking&&<button type="button" onClick={onStop}>Detener GPS</button>}
  </div>
 </section>;
}
