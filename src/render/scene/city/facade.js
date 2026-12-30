/* Ściany i dachy budynków. aR = u wzdłuż ściany, wysokość nad ziemią, wysokość budynku, ziarno;
   aQ.x = ściana, aQ.y = szkło, aQ.z = rodzaj dachu (0 płaski, 1 dachówka, 2 murek albo skrzynka).
   Balkony i wnęki okien nie są bryłami: shader liczy, w co trafia promień z kamery, więc nie dokładają trójkątów. */
export const BUILD = `
    vec3 bc=diffuseColor.rgb,f=texture2D(uN,vW.xz*.12).rgb;
    if(vQ.x>.5){
      float glassy=vQ.y; vec2 room=vec2(mix(3.1,2.2,glassy),3.4),at=vR.xy,q=at/room,aw=fwidth(q);
      float bl=clamp(max(aw.x,aw.y)*1.4,0.,1.),inside=step(vR.y,vR.z-.7)*step(vR.z,900.)*step(4.,vR.z),deep=uSurfK*(1.-bl)*inside;
      vec3 stone=bc*(.9+.2*f.r); float dim=1.,bare=1.; vec2 slide=vec2(0.);
      if(deep>.01){
        /* skąd patrzy kamera w układzie ściany: ile w bok i w górę na każdy metr od ściany */
        vec3 dx=dFdx(vW),dy=dFdy(vW),nw=normalize(cross(dx,dy)),eye=normalize(cameraPosition-vW); if(dot(nw,eye)<0.)nw=-nw;
        vec3 side=normalize(cross(vec3(0.,1.,0.),nw)); if(dot(side,dx)*dFdx(vR.x)+dot(side,dy)*dFdy(vR.x)<0.)side=-side;
        slide=vec2(dot(eye,side),eye.y)/max(dot(eye,nw),.22);
        /* balkon wystaje 0,9 m: promień trafia w barierkę, w płytę albo dopiero w ścianę */
        float style=fract(vR.w*13.7);
        if(glassy<.5&&style>.28&&vR.z>7.){
          vec2 far_=at+slide*.9; float col=floor(far_.x/3.1),row=floor(far_.y/3.4),y=far_.y-row*3.4,part=fract(far_.x/3.1);
          float here=style>.62?1.:step(.45,rnd(vec2(floor(col*.5),floor(vR.w*57.))))*step(.06,part)*step(part,.94);
          here*=step(.5,row)*step(far_.y,vR.z-.5);
          float bars=mix(.45,step(.55,fract(far_.x*7.)),1.-smoothstep(.02,.07,length(fwidth(far_))));
          if(here>.5){
            if(y<.22){ stone=mix(vec3(.80,.78,.72),bc,.25); bare=0.; }
            else if(y>.97&&y<1.05){ stone=vec3(.5,.5,.48); bare=0.; }
            else if(y<1.05&&style>.8){ stone=mix(vec3(.42,.52,.56),bc,.3); bare=0.; }
            else if(at.y<row*3.4+.22){ stone=vec3(.40,.37,.33)*(.75+.5*rnd(vec2(col,row))); bare=0.; }
            if(y>=.22&&y<=.97&&style<=.8)stone=mix(stone,vec3(.10,.11,.12),bars*.75);
            /* ściana pod płytą wyższego piętra jest w cieniu */
            dim=mix(1.,.62,smoothstep(1.2,3.3,mod(at.y,3.4))*bare);
          }
        }
      }
      vec2 c=fract(q),lo=mix(vec2(.26,.30),vec2(.07,.18),glassy),hi=mix(vec2(.74,.80),vec2(.93,.92),glassy);
      if(glassy<.5&&uSurfK>0.){ lo=vec2(.29,.12); hi=vec2(.71,.76); }
      #define PANE(z) (smoothstep(lo.x-aw.x,lo.x+aw.x,z.x)*smoothstep(hi.x+aw.x,hi.x-aw.x,z.x)*smoothstep(lo.y-aw.y,lo.y+aw.y,z.y)*smoothstep(hi.y+aw.y,hi.y-aw.y,z.y))
      float w=mix(PANE(c),(hi.x-lo.x)*(hi.y-lo.y),bl)*inside*mix(1.,bare,deep);
      float hs=fract(sin(dot(floor(q)+floor(vR.w*91.),vec2(12.9898,78.233)))*43758.5453),on=mix(step(.52,hs),.48,bl);
      if(deep>.01&&bare>.5){
        /* szyba leży 28 cm za licem ściany, więc widać też bok i dół wnęki */
        vec2 z=c-slide*.28/room; float pane=PANE(z); vec2 bar=abs(z-(lo+hi)*.5)/(hi-lo); float frame=max(step(.44,max(bar.x,bar.y)),step(bar.x,.03))*(1.-glassy);
        stone=mix(stone,stone*.62,w*(1.-pane)*deep); stone=mix(stone,vec3(.74,.73,.69),w*pane*frame*deep); 
        if(fract(vR.w*5.1)>.45&&glassy<.5){
          float shut=(step(hi.x+.01,c.x)*step(c.x,hi.x+.17)+step(c.x,lo.x-.01)*step(lo.x-.17,c.x))*step(lo.y,c.y)*step(c.y,hi.y)*deep;
          stone=mix(stone,(fract(vR.w*3.3)<.5?vec3(.16,.27,.23):vec3(.25,.30,.38))*(.8+.4*step(.5,fract(at.y*6.))),shut);
        }
        w*=mix(1.,pane*(1.-frame),deep);
      }
      vec3 gl=mix(vec3(.10,.13,.16),vec3(.17,.25,.31),glassy)*mix(1.,.7+.9*hs,uSurfK); bc=mix(stone*dim,gl,w); gRough=mix(.86,mix(.22,.12,uSurfK),w);
      vec3 wc=mix(vec3(1.,.72,.38),vec3(.85,.92,1.),step(.72,fract(vR.w*7.3+hs*.35)));
      /* wieczorem świeci mniej okien, a każde trochę inaczej */
      on*=mix(1.,mix(step(.72,hs)*(.35+.9*fract(hs*7.7)),.55,bl),uSurfK);
      gEmi=wc*w*on*uNight*(.55+.5*glassy);
      bc*=.80+.20*smoothstep(0.,7.,vR.y); bc*=1.-.16*uSurfK*smoothstep(.45,.8,texture2D(uN,vec2(vR.x*.05,vR.y*.012)).g);
    }else if(vQ.z>1.5){ bc*=.86+.28*f.r; gRough=.8; }
    else if(vQ.z>.5){
      /* dachówka: rzędy co 33 cm, a z daleka tylko nierówna barwa */
      float near_=1.-smoothstep(.05,.2,length(fwidth(vR.xy))),row=floor(vR.y/.33),k=rnd(vec2(floor(vR.x/.25+mod(row,2.)*.5),row));
      bc*=(.80+.4*f.r)*(1.+(k-.5)*.45*near_)*(1.-.35*near_*smoothstep(.72,1.,fract(vR.y/.33))); gRough=.9;
    }else{
      bc=pow(bc,vec3(1.12))*(.68+.3*f.g); float gx=step(.955,fract(vW.x/9.+f.b*.02))+step(.955,fract(vW.z/9.)); bc*=1.-.07*min(gx,1.); gRough=.92;
      if(uSurfK>0.){
        /* papa: pasy co 1,1 m z zakładem, a barwa ścian przechodzi na dach tylko trochę */
        float px=length(fwidth(vW.xz)),seen=1.-smoothstep(.06,.25,px),strip=vW.x/1.1,lap=smoothstep(.93,.97,fract(strip));
        float base=dot(bc,vec3(.33)),tone=rnd(vec2(floor(strip),floor(vR.w*31.)+floor(vW.z/9.)));
        vec3 felt=mix(vec3(base),bc,.45)*(.80+.10*f.b)*(1.+(tone-.5)*.12*seen)*(1.-.16*lap*seen);
        felt*=1.+(texture2D(uTarmac,vW.xz/5.).r-.5)*.35; bc=mix(bc,felt,uSurfK);
      }
    }
    diffuseColor.rgb=bc*mix(1.,.6,uNight);`;
