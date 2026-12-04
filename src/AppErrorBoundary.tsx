import React from 'react';
import PersonalBackup from './PersonalBackup';

type State={message:string|null};

// Render and effect failures must leave a usable way to preserve personal data.
// This screen neither clears storage nor changes the user's saved settings.
export default class AppErrorBoundary extends React.Component<React.PropsWithChildren,State>{
 state:State={message:null};

 static getDerivedStateFromError(error:unknown):State{
  const message=error instanceof Error?error.message:typeof error==='string'?error:'Error inesperado al mostrar la aplicación';
  return {message:message.replace(/\s+/g,' ').trim().slice(0,240)||'Error inesperado al mostrar la aplicación'};
 }

 componentDidMount(){this.markState();}
 componentDidUpdate(){this.markState();}
 componentDidCatch(){document.getElementById('startup-recovery-title')?.focus();}

 private markState(){
  document.getElementById('root')?.setAttribute('data-app-state',this.state.message===null?'ready':'recovery');
 }

 private retry=()=>{
  const url=new URL(window.location.href);
  url.searchParams.set('recarga',String(Date.now()));
  window.location.replace(url.href);
 };

 render(){
  if(this.state.message===null)return this.props.children;
  return <main className="startupRecovery" data-app-recovery="react">
   <section aria-labelledby="startup-recovery-title">
    <h1 id="startup-recovery-title" tabIndex={-1}>No se ha podido abrir Carga Gratis</h1>
    <p role="alert">La aplicación ha encontrado un problema al mostrar esta pantalla.</p>
    <p>Esta pantalla no borra tus favoritos ni ajustes. Puedes guardar una copia antes de volver a intentarlo.</p>
    <button type="button" className="primary" onClick={this.retry}>Reintentar</button>
    <details><summary>Ver diagnóstico</summary><p>Versión {__APP_VERSION__} · {this.state.message}</p></details>
   </section>
   <PersonalBackup/>
  </main>;
 }
}
