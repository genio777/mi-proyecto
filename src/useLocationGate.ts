import {useCallback,useEffect,useRef,useState} from 'react';
import {Capacitor} from '@capacitor/core';
import {Geolocation} from '@capacitor/geolocation';
import {createLocationGate} from './location-gate.mjs';

export type LocationGateStatus='idle'|'watching'|'ready'|'inaccurate'|'stale'|'denied'|'unavailable'|'timeout'|'invalid';
export type LocationGateState={
 ready:boolean;
 reason:string;
 status:LocationGateStatus;
 tracking:boolean;
 coordinates:[number,number]|null;
 accuracyMetres:number|null;
 timestamp:number|null;
};
type Coordinates=[number,number];
type Gate={
 getState:()=>LocationGateState;
 subscribe:(listener:(state:LocationGateState)=>void)=>()=>void;
 start:()=>void;
 stop:()=>void;
 validateNow:()=>unknown;
 dispose:()=>void;
};
const idleState=():LocationGateState=>({ready:false,reason:'idle',status:'idle',tracking:false,coordinates:null,accuracyMetres:null,timestamp:null});
const locationOptions={enableHighAccuracy:true,maximumAge:0,timeout:15000,minimumUpdateInterval:5000};

function locationError(error:unknown):{code:string}{
 const code=typeof error==='object'&&error!==null&&'code' in error?(error as {code:unknown}).code:null;
 if(code===1||code==='denied'||code==='OS-PLUG-GLOC-0003'||code==='OS-PLUG-GLOC-0008'||code==='OS-PLUG-GLOC-0009')return {code:'denied'};
 if(code===3||code==='timeout'||code==='OS-PLUG-GLOC-0010')return {code:'timeout'};
 if(code==='invalid'||['OS-PLUG-GLOC-0004','OS-PLUG-GLOC-0005','OS-PLUG-GLOC-0006','OS-PLUG-GLOC-0011','OS-PLUG-GLOC-0012','OS-PLUG-GLOC-0013'].includes(String(code)))return {code:'invalid'};
 return {code:'unavailable'};
}

// Local watch IDs exist before a permission dialog or a native watch promise
// resolves. Cancelling during either operation therefore cannot start a late
// watch, and restarting while the dialog is open shares the same request.
function createLocationAdapter(){
 type Watch={cancelled:boolean;browserId?:number;nativeId?:string};
 const watches=new Map<string,Watch>();
 let sequence=0,disposed=false;
 let permissionRequest:ReturnType<typeof Geolocation.requestPermissions>|null=null;
 const requestPermission=()=>{
  if(!permissionRequest){
   const operation=Geolocation.requestPermissions();permissionRequest=operation;
   void operation.then(()=>{if(permissionRequest===operation)permissionRequest=null;},()=>{if(permissionRequest===operation)permissionRequest=null;});
  }
  return permissionRequest;
 };
 const clearWatch=(id:string)=>{
  const watch=watches.get(id);if(!watch)return;
  watch.cancelled=true;watches.delete(id);
  if(watch.browserId!==undefined)navigator.geolocation?.clearWatch(watch.browserId);
  if(watch.nativeId!==undefined)return Geolocation.clearWatch({id:watch.nativeId});
 };
 return {
  watchPosition:(success:(position:unknown)=>void,error:(error:{code:string})=>void)=>{
   const id='location-watch-'+(++sequence),watch:Watch={cancelled:false};watches.set(id,watch);
   const active=()=>!disposed&&!watch.cancelled&&watches.get(id)===watch;
   const fail=(cause:unknown)=>{if(active())error(locationError(cause));};
   if(Capacitor.isNativePlatform()){
    void (async()=>{
     const permission=await requestPermission();if(!active())return;
     if(permission.location!=='granted'&&permission.coarseLocation!=='granted'){fail({code:'denied'});return;}
     const nativeId=await Geolocation.watchPosition(locationOptions,(position,cause)=>{
      if(!active())return;
      if(cause)fail(cause);else if(position)success(position);else fail({code:'invalid'});
     });
     watch.nativeId=nativeId;
     if(!active())await Geolocation.clearWatch({id:nativeId});
    })().catch(fail);
   }else{
    try{
     if(typeof navigator==='undefined'||!navigator.geolocation){
      queueMicrotask(()=>fail({code:'unavailable'}));
     }else{
      watch.browserId=navigator.geolocation.watchPosition(position=>{if(active())success(position);},fail,locationOptions);
     }
    }catch(cause){fail(cause);}
   }
   return id;
  },
  clearWatch,
  dispose:()=>{
   disposed=true;
   for(const id of Array.from(watches.keys())){
    try{void Promise.resolve(clearWatch(id)).catch(()=>{});}catch{/* Best-effort native cleanup; callbacks are already revoked. */}
   }
  }
 };
}

export default function useLocationGate(){
 const [state,setState]=useState<LocationGateState>(idleState);
 const controller=useRef<Gate|null>(null);
 const acquisition=useRef<Promise<Coordinates|null>|null>(null);
 const cancelAcquisition=useRef<(()=>void)|null>(null);

 useEffect(()=>{
  const adapter=createLocationAdapter();
  const gate=createLocationGate({watchPosition:adapter.watchPosition,clearWatch:adapter.clearWatch}) as Gate;
  controller.current=gate;
  const unsubscribe=gate.subscribe(setState);setState(gate.getState());
  // Timers can be paused while a WebView/browser is in the background. Recheck
  // its last fix on return without starting a watch or requesting permission.
  const revalidate=()=>{gate.validateNow();};
  const suspend=()=>{cancelAcquisition.current?.();gate.stop();};
  document.addEventListener('visibilitychange',revalidate);window.addEventListener('focus',revalidate);
  window.addEventListener('pagehide',suspend);
  // Merely opening the app never requests permission or starts tracking.
  return()=>{
   document.removeEventListener('visibilitychange',revalidate);window.removeEventListener('focus',revalidate);
   window.removeEventListener('pagehide',suspend);
   unsubscribe();if(controller.current===gate)controller.current=null;
   cancelAcquisition.current?.();gate.dispose();adapter.dispose();
  };
 },[]);

 const start=useCallback(()=>{controller.current?.start();},[]);
 const stop=useCallback(()=>{cancelAcquisition.current?.();controller.current?.stop();},[]);
 const refresh=useCallback(()=>{
  cancelAcquisition.current?.();const gate=controller.current;if(!gate)return;
  gate.stop();gate.start();
 },[]);
 const validateNow=useCallback(()=>{
  const gate=controller.current;if(!gate)return idleState();
  gate.validateNow();return gate.getState();
 },[]);

 const acquire=useCallback(():Promise<Coordinates|null>=>{
  const gate=controller.current;if(!gate)return Promise.resolve(null);
  gate.validateNow();const initial=gate.getState();
  if(initial.ready&&initial.coordinates)return Promise.resolve(initial.coordinates);
  if(acquisition.current)return acquisition.current;
  let resolveResult:(coordinates:Coordinates|null)=>void=()=>{};
  const promise=new Promise<Coordinates|null>(resolve=>{resolveResult=resolve;});acquisition.current=promise;
  let settled=false,armed=false;
  let unsubscribe=()=>{};
  let timer:ReturnType<typeof setTimeout>|undefined;
  const finish=(coordinates:Coordinates|null)=>{
   if(settled)return;settled=true;unsubscribe();if(timer!==undefined)clearTimeout(timer);
   if(acquisition.current===promise){acquisition.current=null;cancelAcquisition.current=null;}
   resolveResult(coordinates);
  };
  const accept=(current:LocationGateState)=>{
   if(!armed||settled)return;
   if(current.ready&&current.coordinates)finish(current.coordinates);
   else if(['denied','unavailable','timeout','invalid'].includes(current.status))finish(null);
  };
  // Subscribe first so a cached/native synchronous callback cannot be missed.
  unsubscribe=gate.subscribe(accept);timer=setTimeout(()=>finish(null),15000);
  cancelAcquisition.current=()=>finish(null);
  if(['denied','unavailable','timeout','invalid'].includes(initial.status))gate.stop();
  armed=true;gate.start();accept(gate.getState());
  return promise;
 },[]);

 return {state,start,stop,refresh,validateNow,acquire};
}
