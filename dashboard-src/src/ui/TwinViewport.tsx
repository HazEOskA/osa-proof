import { useEffect, useRef, useState } from "react";
import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { checkTwinGlb, MAX_TWIN_BYTES } from "./twin-glb";
import { disposeObject, sentinel } from "./twin-scene";
import style from "./TwinViewport.module.css";

type Status = "idle" | "busy" | "error";
const statusText = {idle:"Gotowy",busy:"Czat wykonuje żądanie",error:"Czat zgłosił błąd"};
const statusColors = {idle:0x45e6ff,busy:0xffc550,error:0xfa6c84};
type SceneApi = { useModel: (bytes?: ArrayBuffer) => Promise<void> };

export default function TwinViewport({agentName,status}:{agentName:string;status:Status}) {
  const box = useRef<HTMLDivElement>(null);
  const api = useRef<SceneApi|null>(null);
  const desiredStatus = useRef(status);
  const requestId = useRef(0);
  const redraw = useRef<(() => void) | null>(null);
  const [canvasState,setCanvasState] = useState<"opening"|"webgl"|"fallback">("opening");
  const [model,setModel] = useState("OSA Sentinel");
  const [error,setError] = useState("");
  desiredStatus.current=status;

  useEffect(()=>{
    const node=box.current;
    if(!node) return;
    let renderer:T.WebGLRenderer;
    try { renderer=new T.WebGLRenderer({alpha:true,antialias:true,powerPreference:"low-power"}); }
    catch { setCanvasState("fallback"); return; }

    let disposed=false,lost=false,visible=false,frame=0,modelEpoch=0;
    const reduce=matchMedia("(prefers-reduced-motion: reduce)");
    const scene=new T.Scene();
    const camera=new T.PerspectiveCamera(38,1,.05,30);
    camera.position.set(1.9,1.35,3.8);
    const canvas=renderer.domElement;
    canvas.setAttribute("aria-label","Interaktywny model Twin 3D");
    canvas.setAttribute("role","img");
    canvas.dataset.testid="osa-twin-canvas";
    node.appendChild(canvas);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1,1.5));
    const orbit=new OrbitControls(camera,canvas);
    orbit.target.set(0,.82,0);
    orbit.enablePan=false;
    // Keep vertical scrolling natural on narrow screens. Orbit is available on desktop.
    orbit.enableZoom=false;
    orbit.enabled=matchMedia("(pointer:fine)").matches;
    orbit.update();

    const stand=new T.Group();
    scene.add(stand);
    const ringMaterial=new T.MeshBasicMaterial({color:0x45e6ff, transparent:true,opacity:.66});
    for(const [radius,height] of [[.75,-.24],[.89,-.27]]) {
      const ring=new T.Mesh(new T.TorusGeometry(radius,.008,6,64),ringMaterial);
      ring.rotation.x=Math.PI/2;
      ring.position.y=height;
      stand.add(ring);
    }
    const key=new T.DirectionalLight(0xc1f7ff,3);
    key.position.set(2,3,4);
    const edge=new T.DirectionalLight(0x24d4f4,2.1);
    edge.position.set(-2,1,-2);
    scene.add(new T.HemisphereLight(0xe4fdff,0x283751,2),key,edge);
    const subject=new T.Group();scene.add(subject);
    let figure:T.Object3D=sentinel();
    subject.add(figure);

    const sync = () => {
      if(disposed||lost) return;
      ringMaterial.color.setHex(statusColors[desiredStatus.current]);
      renderer.render(scene,camera);
    };
    redraw.current=sync;
    let last = 0;
    function tick(now:number) {
      frame=0;
      if(disposed||lost||document.hidden||!visible||reduce.matches) return;
      if(now-last>30) {
        const elapsed=last?Math.min(now-last,90):0;
        last=now;
        if(!dragging) subject.rotation.y += elapsed * (desiredStatus.current==="busy"?.00075:.00032);
        subject.position.y=Math.sin(now*.0018)*.026;
        ringMaterial.opacity=desiredStatus.current==="busy"?.45 + .22*Math.sin(now*.004):.58;
        sync();
      }
      frame=requestAnimationFrame(tick);
    }
    let dragging=false;
    const grab=()=>{dragging=true;}, release=()=>{dragging=false;};
    orbit.addEventListener("change",sync);
    orbit.addEventListener("start",grab);
    orbit.addEventListener("end",release);
    function schedule(){
      cancelAnimationFrame(frame);frame=0;last=0;
      if(!lost&&visible&&!document.hidden) {
        if(reduce.matches) sync(); else frame=requestAnimationFrame(tick);
      }
    }
    const resize=new ResizeObserver(()=>{
      const x=node.clientWidth,y=node.clientHeight;
      if(!x||!y) return;
      camera.aspect=x/y;
      camera.updateProjectionMatrix();
      renderer.setSize(x,y,false);
      sync();
    });
    resize.observe(node);
    const intersection=new IntersectionObserver(([entry])=>{visible=Boolean(entry?.isIntersecting);schedule();});
    intersection.observe(node);
    reduce.addEventListener("change",schedule);
    document.addEventListener("visibilitychange",schedule);
    function onLost(event:Event) {
      event.preventDefault();
      lost=true;cancelAnimationFrame(frame);setCanvasState("fallback");
    }
    function onRestored(){lost=false;setCanvasState("webgl");schedule();}
    canvas.addEventListener("webglcontextlost",onLost);
    canvas.addEventListener("webglcontextrestored",onRestored);
    api.current={
      async useModel(bytes) {
        const id=++modelEpoch;
        let next:T.Object3D;
        if(!bytes) next=sentinel();
        else {
          checkTwinGlb(bytes);
          const manager=new T.LoadingManager();
          // GLTFLoader internally uses temporary URLs for embedded images. All
          // references in the original GLB were rejected by checkTwinGlb.
          manager.setURLModifier(url=>{if(!url.startsWith("blob:")) throw Error("Odwołanie poza plik GLB."); return url;});
          const parsed=await new GLTFLoader(manager).parseAsync(bytes,"");
          next=parsed.scene;
          const bounds=new T.Box3().setFromObject(next);
          const size=bounds.getSize(new T.Vector3());
          const max=Math.max(size.x,size.y,size.z);
          if(!Number.isFinite(max)||max<=0) {disposeObject(next);throw Error("Model nie zawiera widocznej geometrii.");}
          const center=bounds.getCenter(new T.Vector3());
          const f=1.98/max;
          const fitted=new T.Group();
          next.position.sub(center);
          fitted.add(next);
          fitted.scale.setScalar(f);
          fitted.position.y=.79;
          next=fitted;
        }
        if(disposed||id!==modelEpoch){disposeObject(next);return;}
        subject.remove(figure);
        disposeObject(figure);
        figure=next;subject.add(figure);
        subject.rotation.y=0;sync();
      }
    };
    setCanvasState("webgl");
    return ()=>{
      disposed=true;api.current=null;redraw.current=null;
      cancelAnimationFrame(frame);
      document.removeEventListener("visibilitychange",schedule);
      reduce.removeEventListener("change",schedule);
      resize.disconnect();intersection.disconnect();
      canvas.removeEventListener("webglcontextlost",onLost);
      canvas.removeEventListener("webglcontextrestored",onRestored);
      orbit.removeEventListener("change",sync);
      orbit.removeEventListener("start",grab);
      orbit.removeEventListener("end",release);
      orbit.dispose();
      disposeObject(scene);
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    };
  },[]);

  useEffect(()=>{redraw.current?.();},[status]);
  async function pick(file?:File) {
    if(!file || !api.current)return;
    const id=++requestId.current;
    const target=api.current;
    setError("");
    try {
      if(!/\.glb$/i.test(file.name)||file.size>MAX_TWIN_BYTES) throw Error("Wybierz samodzielny plik .glb do 12 MB.");
      const bytes=await file.arrayBuffer();
      if(id!==requestId.current || api.current!==target)return;
      await target.useModel(bytes);
      if(id===requestId.current&&api.current===target) setModel(file.name);
    } catch (e) {
      if(id===requestId.current&&api.current===target) setError(e instanceof Error?e.message:"Nie można otworzyć modelu.");
    }
  }
  async function reset() {
    ++requestId.current;
    setError("");
    await api.current?.useModel();
    setModel("OSA Sentinel");
  }

  return <aside aria-label="Twin 3D" data-testid="osa-twin-panel" className={style.panel} data-status={status}>
    <div className={style.head}><span className={style.label}>OSA / TWIN 3D</span><span className={style.state}>{statusText[status]}</span></div>
    <div className={style.stage}>
      <div ref={box} className={style.canvas} data-ready={canvasState==="webgl"} />
      {canvasState!=="webgl"&&<div className={style.fallback} role="img" aria-label="Twin Sentinel w wersji 2D">
        <svg viewBox="0 0 120 86" aria-hidden="true"><path d="M37 33 8 15 19 52 38 56M83 33l29-18-11 37-19 4M48 13l-9-9m33 9 9-9M44 21l16-9 16 9 4 22-20 14-20-14zM43 49l-6 14 23 19 23-19-6-14" fill="#061a24" stroke="currentColor" strokeWidth="2"/><path d="m48 28 9 5-9 3m24-8-9 5 9 3m-12 25 6 6-6 7-6-7z" fill="#ffc550"/></svg>
        <span>{canvasState==="fallback"?"Tryb 2D · WebGL niedostępny":"Uruchamianie widoku…"}</span>
      </div>}
    </div>
    <div className={style.footer}>
      <div className={style.name}><strong data-testid="osa-twin-model">{model}</strong><span>{agentName} · tylko warstwa wizualna</span></div>
      {canvasState==="webgl"&&<div className={style.actions}>
        <label className={style.file}>Wybierz GLB<input type="file" accept=".glb,model/gltf-binary" aria-label="Wybierz model GLB"
          onChange={event=>{const file=event.target.files?.[0];event.target.value="";void pick(file);}} /></label>
        {model!=="OSA Sentinel"&&<button type="button" onClick={()=>void reset()}>Przywróć OSA</button>}
      </div>}
    </div>
    {error&&<p role="alert" className={style.error}>{error}</p>}
  </aside>;
}
