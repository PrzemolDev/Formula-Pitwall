/* Ściany domów na torach z generatora. Każda ściana ma własny, równy podział na osie okien i piętra, więc okno nigdy nie
   zawija się za róg. aV = miejsce wzdłuż ściany i jej długość (m), aQ.w = rodzaj domu: 1 kamienica, 2 blok, 3 dom
   jednorodzinny, 4 hala albo garaż, 5 czerwona cegła. Barwa ściany przychodzi z paczki w kolorze wierzchołka. */
import { BUILD } from './facade.js';

const STREET = `
    if(vQ.x>.5&&vQ.w>.5){
      vec3 bc=diffuseColor.rgb; float st=vQ.w,u=vV.x,L=vV.y,y=vR.y,H=vR.z,sd=vR.w,f=texture2D(uN,vec2(vV.x,vR.y)*.11+vR.w*7.).r;
      bool old=st<1.5,slab=st>1.5&&st<2.5,home=st>2.5&&st<3.5,hall=st>3.5&&st<4.5,brick=st>4.5;
      float bay=old?2.7:slab?3.1:home?3.7:hall?5.5:2.9,rise=old?3.5:slab?2.85:home?2.9:hall?4.6:3.5;
      float foot=hall?.2:.55,cap=old||brick?.85:.35,nb=max(1.,floor(L/bay+.3)),bw=L/nb,nf=max(1.,floor((H-foot-cap)/rise+.3)),fh=max(1.9,(H-foot-cap)/nf);
      vec2 at=vec2(u,y),q=vec2(u/bw,(y-foot)/fh),id=floor(q),c=(q-id)*vec2(bw,fh),aw=fwidth(at)+1e-4;
      float bl=clamp(max(aw.x/bw,aw.y/fh)*1.5,0.,1.),near_=1.-smoothstep(.04,.16,max(aw.x,aw.y)),inside=step(0.,q.y)*step(q.y,nf)*step(1.9,L)*step(2.3,H)*step(vR.z,900.);
      #define BOX(p,h) (smoothstep(-(h).x-aw.x,-(h).x+aw.x,(p).x)*smoothstep((h).x+aw.x,(h).x-aw.x,(p).x)*smoothstep(-(h).y-aw.y,-(h).y+aw.y,(p).y)*smoothstep((h).y+aw.y,(h).y-aw.y,(p).y))
      #define BAND(a,b) (smoothstep((a)-aw.y,(a)+aw.y,y)*smoothstep((b)+aw.y,(b)-aw.y,y))
      bool shop=old&&id.y<.5&&H>7.5&&fract(sd*17.3)>.5;
      vec2 ws=old?vec2(1.02,1.78):slab?vec2(1.75,1.42):home?vec2(1.35,1.32):hall?vec2(min(bw*.72,3.8),.85):vec2(1.02,1.7);
      vec2 wc=vec2(bw*.5,hall?fh*.74:min(.85+ws.y*.5,fh-ws.y*.5-.22));
      if(shop){ ws=vec2(bw*.78,2.15); wc.y=1.2; }
      float door=(old||home||brick||slab)&&id.y<.5&&abs(id.x-floor(nb*.5))<.5&&L>7.&&!shop?1.:0.;
      if(door>.5){ ws=vec2(1.2,2.15); wc.y=.72; }
      if(slab&&door>.5)ws.x=1.8;
      vec2 p=c-wc; float pane=BOX(p,ws*.5),share=ws.x*ws.y/(bw*fh);
      /* białe obramienia, tynk bez smug, ciemniejszy cokół */
      vec3 trim=brick?mix(bc,vec3(.62,.55,.44),.7):mix(bc,vec3(.86,.84,.79),.68),wall=bc*(.90+.20*f);
      if(brick){ float row=floor(y/.085),k=rnd(vec2(floor(u/.25+mod(row,2.)*.5),row)); wall*=1.+(k-.5)*.5*near_; wall*=1.-.22*near_*max(step(.86,fract(y/.085)),step(.95,fract(u/.25+mod(row,2.)*.5))); }
      if(slab){
        /* wielka płyta po dociepleniu: barwne pionowe pola, spoiny i loggie */
        float part=floor(id.x/2.); if(fract(sd*9.1)>.35&&mod(part+floor(sd*7.),3.)<.5)wall=mix(wall,mix(wall.gbr,vec3(.72,.52,.34),.45),.42);
        wall*=1.-.10*(1.-smoothstep(.02,.02+aw.y*1.5,abs(c.y)))*(1.-bl);
        bool logg=mod(id.x,3.)==1.&&nb>4.&&fract(sd*5.7)>.3&&id.y>.5;
        if(logg){ vec2 o=c-vec2(bw*.5,fh*.5); float hole=BOX(o,vec2(bw*.44,fh*.43))*inside*(1.-bl); wall=mix(wall,wall*.5,hole); float rail=BOX((c-vec2(bw*.5,fh*.07+.52)),vec2(bw*.46,.5))*inside*(1.-bl); wall=mix(wall,mix(trim,vec3(.48,.55,.58),step(.5,fract(sd*3.1))),rail); pane*=1.-rail; }
      }
      if(hall){ wall*=1.-.13*near_*step(.5,fract(u/.28)); if(H<4.2&&bw>2.4&&fract(sd*11.)>.3){ float gate=BOX((c-vec2(bw*.5,1.12)),vec2(min(bw*.42,1.35),1.12))*inside; wall=mix(wall,vec3(.32,.34,.35)*(.9+.2*step(.5,fract(y*4.))),gate); pane=0.; share=0.; } }
      if(old||brick){
        float frame=BOX(p,(ws*.5+vec2(.17,.17)))*inside*(1.-bl); if(!shop)wall=mix(wall,trim,frame*(old?.9:.65));
        float sill=BOX((p+vec2(0.,ws.y*.5+.18)),vec2(ws.x*.5+.28,.07))*inside*(1.-bl)*(1.-door); wall=mix(wall,trim*.92,sill);
        float eave=BAND((H-.62),(H+.02)),shade=BAND((H-.86),(H-.62)),belt=H>7.?BAND((foot+fh-.16),(foot+fh+.10)):0.;
        wall=mix(wall,trim,max(eave,belt*.9)); wall*=1.-.30*shade; wall*=1.-.25*(H>7.?BAND((foot+fh-.30),(foot+fh-.16)):0.);
        if(old&&H>7.&&fract(sd*23.)>.45&&y<foot+fh-.16){ float rust=smoothstep(.04,.04+aw.y,abs(fract(y/.45)-.5)*.45); wall*=mix(.84,1.,mix(rust,.93,1.-near_)); }
      }
      if(home){ float frame=BOX(p,(ws*.5+vec2(.1,.1)))*inside*(1.-bl); wall=mix(wall,trim,frame*.8); }
      wall=mix(wall,wall*vec3(.60,.58,.56),smoothstep(foot+aw.y,foot-aw.y,y)*(hall?.3:1.));
      wall*=.86+.14*smoothstep(0.,5.,y); 
      float w=mix(pane,share,bl)*inside; vec3 stone=wall; vec2 slide=vec2(0.); float keep=1.;
      if(uSurfK>.01&&bl<.9){
        /* szyba leży 16 cm za licem ściany: widać bok i cień wnęki */
        vec3 dx=dFdx(vW),dy=dFdy(vW),nw=normalize(cross(dx,dy)),eye=normalize(cameraPosition-vW); if(dot(nw,eye)<0.)nw=-nw;
        vec3 side=normalize(cross(vec3(0.,1.,0.),nw)); if(dot(side,dx)*dFdx(u)+dot(side,dy)*dFdy(u)<0.)side=-side;
        slide=vec2(dot(eye,side),eye.y)/max(dot(eye,nw),.25)*.16;
        vec2 z=p-slide; float glass=BOX(z,ws*.5),k=uSurfK*(1.-bl); stone=mix(stone,stone*.55,pane*(1.-glass)*k);
        vec2 e=ws*.5-abs(z); float fr=max(1.-smoothstep(.06,.06+aw.x,min(e.x,e.y)),1.-smoothstep(.03,.03+aw.x,abs(shop?fract(z.x/1.3)*1.3-.65:z.x))); if(!shop&&!hall&&door<.5)fr=max(fr,1.-smoothstep(.03,.03+aw.y,abs(z.y-ws.y*.17)));
        vec3 rama=door>.5&&!slab?vec3(.20,.13,.09):shop?vec3(.16,.16,.17):vec3(.80,.79,.76);
        stone=mix(stone,rama,fr*pane*glass*k); keep=mix(1.,glass*(1.-fr),k);
      }
      w*=keep;
      float hs=fract(sin(dot(id+floor(sd*91.)+floor(vW.xz*.02),vec2(12.9898,78.233)))*43758.5453);
      vec3 gl=vec3(.085,.11,.135)*(.7+.8*hs); if(!hall&&!shop)gl=mix(gl,vec3(.50,.48,.44),step(.62,hs)*.55*step(fract(hs*13.)*.9-.45,p.y/ws.y));
      if(door>.5&&!slab)gl=mix(vec3(.20,.13,.09),gl,step(.55,p.y/ws.y+.3));
      bc=mix(stone,gl,w); gRough=mix(.88,.16,w);
      float on=mix(step(.66,hs)*(.35+.9*fract(hs*7.7)),.3,bl); if(shop)on=.9;
      gEmi=mix(vec3(1.,.72,.38),vec3(.85,.92,1.),step(.72,fract(sd*7.3+hs*.35)))*w*on*uNight*(hall?.15:.55);
      diffuseColor.rgb=bc*mix(1.,.6,uNight);
    }else{`;
export const BUILD_STREET = `${STREET}${BUILD}\n    }`;
