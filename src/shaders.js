// All GLSL lives here. The glass is ray traced, not faked: every pixel follows light through
// the outer wall, the round chamber, the liquid's surface and back out onto the room.

export const quadVS = `#version 300 es
out vec2 uv;
void main(){ vec2 p=vec2(gl_VertexID==1?3.:-1., gl_VertexID==2?3.:-1.); uv=p*.5+.5; gl_Position=vec4(p,0.,1.); }`;

const head = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
`;

const noise = `
float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
vec2 h22(vec2 p){ float n=h21(p); return vec2(n,h21(p+n+17.7)); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float s=0.,a=.5; for(int i=0;i<4;i++){ s+=a*vn(p); p=mat2(1.6,1.2,-1.2,1.6)*p; a*=.5; } return s; }
`;

// ---------- the room: shared by everything that reflects or lights ----------
const room = `
uniform vec3 uWall;     // colour of the room, linear
uniform vec3 uMix;      // citrus, fig, oud, 0..1
uniform float uT;
uniform vec3 uKey;      // colour and strength of the lamp
const float FY=-1.18;   // floor height
const float WZ=-1.70;   // back wall
// A bright-field photography set: white all round, two black flags at the sides, strip lights in front.
vec3 env(vec3 d, float r){
  float s=.05+r*.5;
  float back=smoothstep(.35,-.35,d.z);
  vec3 c=uWall*mix(.34,1.,back);
  float ax=abs(d.x);
  float flag=smoothstep(.46-s,.46+s,ax)*(1.-.75*smoothstep(.93-s*.5,.93+s*.5,ax))*(1.-smoothstep(.45,.8,abs(d.y)));
  c=mix(c,uWall*.045,flag);
  c=mix(c,uWall*.10,smoothstep(-.35,-.8,d.y)*(1.-back*.6)*.8);
  float top=smoothstep(.62-s,.62+s,d.y); c=mix(c,uWall*1.5+.15,top*.85);
  // strips
  vec2 q=vec2(atan(d.x,d.z),d.y);
  float k=1./(1.+r*5.);
  float a=smoothstep(.10+s,.10-s*.3,abs(q.x+.72))*smoothstep(.62+s,.62-s,abs(q.y-.08));
  float b=smoothstep(.035+s,.035-s*.3,abs(q.x-.95))*smoothstep(.70+s,.70-s,abs(q.y-.05));
  return c+(a*5.+b*7.)*k*mix(vec3(1.),vec3(1.,.72,.45),uMix.z*.7)*(.35+.65*uWall)*uKey;
}
vec3 metal(vec3 n, vec3 v, vec3 f0, float r){
  vec3 d=reflect(v,n); float f=pow(1.-max(dot(n,-v),0.),5.);
  return env(d,r)*(f0+(1.-f0)*f);
}
`;

// ---------- the bottle: geometry and light path, used by the bottle and by the caustics ----------
const glass = `
uniform vec3 uC; uniform mat3 uR;        // centre, object to world
uniform vec3 uNL; uniform float uH;      // liquid surface: normal in bottle space, height
uniform vec3 uFrac;                      // layer boundaries 0..1, and stir
uniform float uRip;                      // ripple strength
uniform float uLift;                     // how far the atomiser has been drawn out
const vec3 OB=vec3(.62,.76,.34); const float OR=.085;
const vec3 CC=vec3(0.,.13,0.); const vec3 CR=vec3(.475,.50,.225);
const float IG=1.50, IL=1.36;
float sdO(vec3 p){ vec3 q=abs(p)-OB+OR; return length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.)-OR; }
vec3 nO(vec3 p){ vec3 q=max(abs(p)-OB+OR,0.); vec3 n=normalize(q+1e-6)*sign(p);
  // hand-cast glass is never quite flat
  n+=.010*vec3(sin(p.y*6.1+p.x*3.),sin(p.x*5.3-p.z*4.),sin(p.y*4.7+1.3)); return normalize(n); }
float sdC(vec3 p){ p-=CC; float k0=length(p/CR),k1=max(length(p/(CR*CR)),1e-3); float e=k0*(k0-1.)/k1;
  float n=max(length(p.xz)-.082,.2-p.y); float k=.09,h=max(k-abs(e-n),0.)/k; return min(e,n)-h*h*k*.25; }
vec3 nC(vec3 p){ const vec2 e=vec2(1,-1)*.0015;
  return normalize(e.xyy*sdC(p+e.xyy)+e.yyx*sdC(p+e.yyx)+e.yxy*sdC(p+e.yxy)+e.xxx*sdC(p+e.xxx)); }
float hsh(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }

const vec3 S_CIT=vec3(.05,.34,3.9), S_FIG=vec3(1.55,.52,4.2), S_OUD=vec3(1.5,4.8,11.);
// colour taken out of the light over one stretch of liquid
vec3 drink(vec3 a, vec3 d, float s){
  vec3 od=vec3(0.); float base=-CR.y; float span=max(uH-base,.02);
  for(int i=0;i<QS;i++){
    vec3 p=a+d*s*(float(i)+.5)/float(QS)-CC;
    float f=(dot(p,uNL)-base)/span;
    float w=sin(p.x*7.+uT*.5+p.y*5.)*sin(p.z*9.-uT*.37+p.x*3.)+.5*sin(p.x*17.-uT*.8+p.y*13.+p.z*8.);
    f+=w*(.012+.16*uFrac.z);
    float soft=.018+.16*uFrac.z;
    float o=1.-smoothstep(uFrac.x-soft,uFrac.x+soft,f);
    float c=smoothstep(uFrac.y-soft,uFrac.y+soft,f);
    od+=S_OUD*o+S_CIT*c+S_FIG*max(0.,1.-o-c);
  }
  return exp(-od*s/float(QS)*2.35);
}
// Follow light that is already inside the wall. True when it leaves through the outer face.
bool path(inout vec3 p, inout vec3 d, out vec3 n, inout vec3 T, inout vec3 glow){
  n=vec3(0,1,0);
  for(int i=0;i<PB;i++){
    float t=0.; bool cav=false;
    for(int j=0;j<MS;j++){ vec3 q=p+d*t; float a=-sdO(q), b=sdC(q); cav=b<a; float m=min(a,b); if(m<.0012) break; t+=m; }
    p+=d*t; T*=exp(-t*vec3(.13,.035,.07));
    if(!cav){ n=nO(p); vec3 r=refract(d,-n,IG); if(dot(r,r)>.1) return true; d=reflect(d,-n); p-=n*.004; continue; }
    if(p.y>.75) { if(uLift>.02) n=-d; else { T*=vec3(.35,.24,.12); n=vec3(0,1,0); } return true; }
    n=nC(p);
    float lev=dot(p-CC,uNL)-uH; bool wet=lev<0.;
    #ifdef DETAIL
    { // bubbles clinging to the inside wall, more of them when the blend is bright
      vec2 g=p.xy*vec2(19.,19.)+vec2(p.z>0.?0.:7.3,wet?-uT*.55*uMix.x:0.); vec2 id=floor(g), f=fract(g)-.5;
      float r=hsh(id); vec2 o=(vec2(hsh(id+3.1),hsh(id+7.7))-.5)*.55; float rad=.05+.17*fract(r*7.);
      float on=step(1.-(.10+.34*uMix.x),r)*(wet?1.:0.); float l=length(f-o)/rad;
      if(on>0.&&l<1.){ n=normalize(n+vec3((f-o)/rad,0.)*1.5*l*l); T*=mix(1.,.55,smoothstep(.72,1.,l)); glow+=T*.5*smoothstep(.35,.0,length(f-o-vec2(-.3,.35)*rad)/rad); }
      T*=1.-.45*exp(-pow(lev/.007,2.));   // meniscus
    }
    #endif
    vec3 r=refract(d,n,wet?IG/IL:IG);
    if(dot(r,r)<.1){ d=reflect(d,n); p+=n*.004; continue; }
    d=r; p-=n*.004;
    for(int k=0;k<3;k++){
      t=0.; for(int j=0;j<MS;j++){ float a=-sdC(p+d*t)*.95; if(a<.0012) break; t+=a; if(p.y+d.y*t>.8) break; }
      float dn=dot(d,uNL), tp=(uH-dot(p-CC,uNL))/(abs(dn)<1e-4?1e-4:dn); bool cross_=tp>.002&&tp<t; float s=cross_?tp:t;
      // dip tube
      float hh=clamp(-dot(p.xz,d.xz)/max(dot(d.xz,d.xz),1e-4),0.,s); float q=length(p.xz+d.xz*hh)/.021;
      if(q<1.&&p.y+d.y*hh>-.30+uLift) T*=mix(vec3(.93),vec3(.42,.44,.46),q*q*q);
      if(wet){ vec3 t0=T; T*=drink(p,d,s); glow+=(t0-T)*vec3(.03,.10,.015)*uMix.y; }
      p+=d*s;
      if(!cross_) break;
      vec3 w=p-CC; vec3 m=normalize(uNL+uRip*vec3(sin(w.x*21.+uT*7.)+.5*sin(w.z*33.-uT*9.),0.,cos(w.z*24.-uT*6.)));
      if(dn>0.) m=-m;
      r=refract(d,m,wet?IL:1./IL);
      if(dot(r,r)<.1) d=reflect(d,m); else { d=r; wet=!wet; }
      p+=d*.004;
    }
    n=nC(p); r=refract(d,-n,wet?IL/IG:1./IG); if(dot(r,r)>.1) d=r; p+=n*.004;
  }
  return false;
}
`;

// ---------- live caustics: a sheet of light rays pushed through the bottle ----------
export const CAU = { x0: -2.3, x1: 2.3, z0: -1.7, z1: 2.9 };
export const LIGHT = [0.20, -0.80, 0.565];
export const causticVS = `#version 300 es
precision highp float;
#define MS 18
#define PB 4
#define QS 4
layout(location=0) in vec2 g; out vec2 a; out vec2 b; out vec3 T; out float ok;
${room}${glass}
uniform vec3 uL; uniform vec4 uCR;
void main(){
  vec3 L=normalize(uL), X=normalize(cross(vec3(0,1,0),L)), Y=cross(L,X);
  vec2 s=(g*2.-1.)*vec2(.92,.92);
  vec3 o=transpose(uR)*(X*s.x+Y*s.y-L*2.2), d=transpose(uR)*L;
  float t=0.,m=1.; for(int i=0;i<34;i++){ m=sdO(o+d*t); if(m<.0015||t>4.5) break; t+=m; }
  T=vec3(0.); ok=0.; vec3 p=o+d*t,n,gl=vec3(0.); vec2 h=vec2(9.);
  if(m<.01){ n=nO(p); float F=.04+.96*pow(1.-max(dot(n,-d),0.),5.); d=refract(d,n,1./IG); p-=n*.004; T=vec3(1.-F);
    if(path(p,d,n,T,gl)){ vec3 e=refract(d,-n,IG); e=uR*e; vec3 w=uR*p+uC;
      if(e.y<-.08){ h=(w+e*(FY-w.y)/e.y).xz; ok=1.; } } }
  a=s; b=h; if(ok<.5) T=vec3(0.);
  gl_Position=ok>.5?vec4((h-uCR.xz)/(uCR.yw-uCR.xz)*2.-1.,0.,1.):vec4(3.,3.,0.,1.);
}`;
export const causticFS = head + `in vec2 a; in vec2 b; in vec3 T; in float ok; out vec4 o;
void main(){ if(ok<.999) discard;
  float A=abs(determinant(mat2(dFdx(a),dFdy(a)))), B=abs(determinant(mat2(dFdx(b),dFdy(b))));
  o=vec4(T*min(A/max(B,1e-9)*1.1,9.),0.); }`;
// shadow of the bottle, dials and brasswork, written to alpha
export const shadowFS = head + `in vec2 uv; out vec4 o;
#define MS 4
#define PB 1
#define QS 1
${room}${glass}
uniform vec3 uL; uniform vec4 uCR; uniform vec3 uDial[3]; uniform float uDR;
void main(){ vec2 h=mix(uCR.xz,uCR.yw,uv); vec3 L=-normalize(uL); vec3 w=vec3(h.x,FY,h.y);
  vec3 ro=transpose(uR)*(w-uC), rd=transpose(uR)*L; float t=.05,s=1.;
  for(int i=0;i<30;i++){ vec3 q=ro+rd*t; float d=min(sdO(q),max(length(q.xz)-.17,abs(q.y-.96-uLift)-.2)); s=min(s,.5+.5*d/(.045*t)); if(s<0.) break; t+=clamp(d,.02,.3); if(t>6.) break; }
  s=max(s,0.); s=s*s*(3.-2.*s);
  float k=1.;
  for(int i=0;i<3;i++){ vec2 c=h-uDial[i].xz; float r=length(c);
    // hard-ish cast shadow of a short cylinder, plus soft contact darkening
    vec2 dir=normalize(uL.xz); float len=.21*length(uL.xz)/-uL.y; float al=clamp(dot(c,dir),0.,len); float q=length(c-dir*al);
    k*=mix(.45,1.,smoothstep(uDR-.03,uDR+.045,q)); k*=1.-.38*exp(-max(r-uDR,0.)*9.); }
  o=vec4(0.,0.,0.,s*k); }`;

// ---------- the room behind the bottle ----------
export const backFS = head + `in vec2 uv; out vec4 o;
${noise}${room}
uniform mat3 uCam; uniform vec3 uEye; uniform vec2 uFov,uShift; uniform vec2 uRes; uniform vec4 uCR; uniform vec2 uGlassUV;
uniform sampler2D uCau,uSha,uType,uDye,uHeat; uniform vec3 uDial[3]; uniform float uDR; uniform float uClear; uniform vec3 uInk;
uniform vec3 uAng; uniform float uTypeOn; uniform vec4 uTR; uniform vec3 uGlow; uniform float uDialOn,uDyeK; uniform vec2 uTray; // where it is, how much of it
float leaf(vec2 p){ // blurred leaf shadows
  float s=0.; for(int i=0;i<2;i++){ float k=float(i); vec2 q=p*(1.5+k*.9)+vec2(k*3.1+sin(uT*.21+k)*.18,sin(uT*.17+k*2.)*.14);
    vec2 id=floor(q),f=fract(q)-.5; float a=h21(id+k*9.)*6.28+sin(uT*.6+h21(id)*9.)*.22; f=mat2(cos(a),sin(a),-sin(a),cos(a))*f;
    float w=.20*(1.-pow(abs(f.x)*2.1,2.)); s+=smoothstep(.05,-.07,abs(f.y)-max(w,-.05))*(1.-.6*exp(-abs(f.y)*60.)*.7); }
  return clamp(s*.62,0.,1.); }
void main(){
  vec2 q=uv*2.-1.; vec3 rd=normalize(uCam*vec3((q-uShift)*uFov,-1.));
  float tw=(WZ-uEye.z)/min(rd.z,-1e-3), tf=rd.y<-1e-3?(FY-uEye.y)/rd.y:1e4;
  bool fl=tf<tw; vec3 w=uEye+rd*min(tw,tf);
  // sweep where wall meets floor, so there is no hard line
  float up=(w.y-FY), dep=w.z-WZ; float cove=fl?smoothstep(0.,1.5,dep):0.;
  vec2 asp=vec2(uRes.x/uRes.y,1.);
  vec3 dye=texture(uDye,uv).rgb*uDyeK; vec2 px=1.5/vec2(textureSize(uDye,0));
  float dl=dot(texture(uDye,uv-vec2(px.x,0.)).rgb,vec3(.4)), dr=dot(texture(uDye,uv+vec2(px.x,0.)).rgb,vec3(.4));
  float dd=dot(texture(uDye,uv-vec2(0.,px.y)).rgb,vec3(.4)), du=dot(texture(uDye,uv+vec2(0.,px.y)).rgb,vec3(.4));
  vec2 g=vec2(dr-dl,du-dd); g/=1.+1.5*length(g); g*=.4+.6*uDyeK;
  float vig=1.-.05*dot(q,q)*.5;
  vec3 wall=uWall*vig*(1.-.05*smoothstep(.9,0.,up)*(fl?0.:1.));
  vec3 fc=uWall*mix(.95,.93,cove);
  if(fl){
    vec2 cu=(w.xz-uCR.xz)/(uCR.yw-uCR.xz); vec4 c=(texture(uCau,cu)*2.+texture(uCau,cu+vec2(.0022,.0007))+texture(uCau,cu-vec2(.0022,.0007))+texture(uCau,cu+vec2(-.0007,.0022))+texture(uCau,cu-vec2(-.0007,.0022)))/6.; c.rgb=mix(vec3(dot(c.rgb,vec3(.3,.5,.2))),c.rgb,1.35); vec2 ed=smoothstep(vec2(0.),vec2(.07),cu)*smoothstep(vec2(1.),vec2(.93),cu); float in_=ed.x*ed.y;
    float sh=mix(1.,texture(uSha,cu).a,in_); vec3 key=mix(vec3(.62),vec3(.60,.46,.34),uMix.z*.6);
    fc=uWall*mix(.95,.955,cove)*(1.-key*(1.-sh)*(.9-.15*uMix.z))+c.rgb*in_*mix(vec3(1.15),vec3(1.9,1.1,.52),uMix.z)*(.55+.45*uWall)*uKey;
    // engraved scales around the dials
    for(int i=0;i<3;i++){ vec2 e=w.xz-uDial[i].xz; float r=length(e); float aa=fwidth(r)+.0008;
      float a=atan(e.x,-e.y); float st=4.7124/10.; float k=a/st; float n=clamp(floor(k+.5),-5.,5.); float da=abs(a-n*st)*r;
      float mj=mod(n+5.,5.)<.5?1.:0.; float r0=uDR*1.22,r1=r0+mix(.028,.05,mj);
      float line=smoothstep(.0035+aa,.0035,da)*smoothstep(r0-aa,r0,r)*smoothstep(r1+aa,r1,r);
      float lit=step(n,uAng[i]-5.+.5);
      fc=mix(fc,uInk,line*mix(.30,.95,lit)*uDialOn); }
  }
  float tin=0.; vec3 vel=vec3(0.);
  if(fl&&uTray.y>.001){ vec2 tp=w.xz-vec2(0.,uTray.x); vec2 tq=abs(tp)-vec2(1.13,.74)+.17; float td=length(max(tq,0.))+min(max(tq.x,tq.y),0.)-.17;
    fc*=1.-.42*exp(-max(td-.05,0.)*9.); // the tray's weight on the floor
    vec2 cu=(w.xz-uCR.xz)/(uCR.yw-uCR.xz); vec4 c=texture(uCau,cu); float sh=texture(uSha,cu).a;
    // velvet: nearly black face on, pale where the pile leans away from the eye
    float brush=fbm(tp*vec2(2.1,3.4)+3.)+.35*fbm(tp*vec2(9.,5.)); vec3 pile=normalize(vec3((brush-.62)*1.5,1.,(fbm(tp*2.7+9.)-.5)*1.3)); float gz=pow(1.-abs(dot(pile,-rd)),2.6);
    float fib=vn(tp*vec2(210.,150.))*.5+vn(tp*vec2(90.,120.))*.5; vec3 vc=mix(vec3(.0065,.010,.021),vec3(.013,.019,.040),fib);
    vel=vc*(.35+.65*uWall)*(.55+.75*sh)+vec3(.10,.135,.23)*gz*(.65+.7*fib)*(.30+.70*sh)*uWall+c.rgb*vec3(.34,.37,.46)*(.7+.6*fib)*uKey;
    vel*=mix(.35,1.,smoothstep(0.,-.16,td)); tin=smoothstep(.004,-.004,td)*uTray.y; }
  vec3 col=fl?mix(wall*.95,fc,smoothstep(0.,.75,dep)):wall;
  { vec2 z=(uv-uGlassUV-vec2(0.,-.03))*asp; col+=uMix.z*min(1.,uWall.r*3.2)*vec3(.30,.175,.085)*exp(-dot(z,z)*13.)+uGlow*(exp(-dot(z,z)*13.)+.16*exp(-dot(z,z)*3.)); }
  col*=mix(vec3(1.),vec3(.74,.90,.70),leaf(vec2(w.x+w.z*.35,fl?-.4-dep:up)*.95)*uMix.y*.62);
  // ---- lettering, behind a skin of frost that the cursor (and the bottle) keeps melted
  float heat=texture(uHeat,uv).r; float near=exp(-dot((uv-uGlassUV)*asp,(uv-uGlassUV)*asp)*9.);
  float melt=clamp(heat+near*.85+uClear,0.,1.); 
  vec2 hp=1./vec2(textureSize(uHeat,0)); vec2 hg=vec2(texture(uHeat,uv+vec2(hp.x,0.)).r-texture(uHeat,uv-vec2(hp.x,0.)).r,texture(uHeat,uv+vec2(0.,hp.y)).r-texture(uHeat,uv-vec2(0.,hp.y)).r);
  float grain=vn(uv*asp*260.)-.5; float frost=(1.-smoothstep(.05,.75,melt))*(1.-.85*uMix.x);
  vec2 tu=(uv-uTR.xy)/uTR.zw; vec2 off=g*.035-hg*.10+vec2(grain,vn(uv*asp*260.+9.)-.5)*.0008*frost;
  // bright blends crack the letters into slivers; heavy ones bleed them like ink into blotting paper
  float cr=smoothstep(.45,1.,uMix.x)*(1.-uMix.z)*(1.-uMix.y*.7); 
  if(cr>.01){ vec2 s=uv*asp*vec2(5.,3.2)+vec2(uv.y*2.6,0.); vec2 id=floor(s),f=fract(s); float bd=9.,sd=9.; vec2 bi; for(int y=-1;y<2;y++)for(int x=-1;x<2;x++){ vec2 c=vec2(x,y),r=c+h22(id+c)-f; float d=dot(r,r); if(d<bd){sd=bd;bd=d;bi=id+c;}else if(d<sd)sd=d; }
    off+=(h22(bi+5.)-.5)*.030*cr*(.5+.8*h21(bi)); }
  float bleed=smoothstep(.3,1.,uMix.z); float lod=max(frost*3.6,bleed*3.2);
  float ca=(.35+length(hg)*14.)*.0035*(1.-frost*.5);
  vec3 ty; for(int i=0;i<3;i++){ vec2 u=tu+off/uTR.zw+vec2(float(i-1)*ca,0.); vec2 lim=step(0.,u)*step(u,vec2(1.)); vec2 k=vec2(uTR.w,uTR.z*asp.x)*frost*.0062/max(uTR.z*uTR.w*asp.x,1e-3); float z=0.; for(int j=0;j<7;j++){ float a=float(j)*2.399; z+=textureLod(uType,u+vec2(cos(a),sin(a))*k*vec2(1.)*sqrt(float(j)+.3),lod).r; } ty[i]=z/7.*lim.x*lim.y; }
  float e=fbm(uv*asp*38.)-.5+.6*(vn(uv*asp*120.)-.5); vec3 bl=smoothstep(.34,.62,ty+e*.34*step(.02,ty.g)); ty=mix(ty,bl*(.86+.2*fbm(uv*asp*14.)),bleed*(1.-frost));
  col=mix(col,uInk,clamp(ty,0.,1.)*uTypeOn*mix(.94,.80,frost));
  // ---- oil film
  col*=exp(-dye); vec3 nn=normalize(vec3(-g*4.,1.)); float sp=pow(max(dot(nn,normalize(vec3(-.45,.6,.75))),0.),40.);
  float base=pow(normalize(vec3(-.45,.6,.75)).z,40.); col+=(sp-base)*.45*(.3+.7*uWall); col*=1.-clamp(dot(g,vec2(.5,-.7)),-.12,.25)*.8; col=mix(col,vel,tin);
  col+=(h21(gl_FragCoord.xy)-.5)/200.;
  o=vec4(sqrt(clamp(col*.8,0.,1.)),1.);   // stored with a little headroom
}`;

// ---------- dials ----------
export const dialVS = `#version 300 es
precision highp float;
layout(location=0) in vec3 p; layout(location=1) in vec3 n; layout(location=2) in vec2 m;
uniform mat4 uVP; uniform vec3 uPos; uniform float uRot,uDR; out vec3 w,N,l; out vec2 M;
void main(){ l=p; M=m; float c=cos(uRot),s=sin(uRot); mat3 r=mat3(c,0,s, 0,1,0, -s,0,c);
  N=r*n; w=r*p*uDR+uPos; gl_Position=uVP*vec4(w,1.); }`;
export const dialFS = head + `in vec3 w,N,l; in vec2 M; out vec4 o;
${noise}${room}
uniform vec3 uEye,uAcc; uniform sampler2D uCau; uniform vec4 uCR; uniform float uDR,uRot,uHot;
void main(){
  vec3 n=normalize(N), v=normalize(w-uEye); float a=atan(l.z,l.x), r=length(l.xz);
  float c=cos(uRot),s=sin(uRot); mat3 R=mat3(c,0,s, 0,1,0, -s,0,c);
  vec3 brass=vec3(.88,.62,.29), col; float mat=M.x;
  vec3 er=R*vec3(cos(a),0.,sin(a)), et=R*vec3(-sin(a),0.,cos(a));
  float ao=uDR>.9?mix(.6,1.,smoothstep(0.,.07,l.y)):mix(.35,1.,smoothstep(0.,.35,l.y));
  if(mat<.5||(mat>1.5&&mat<2.5)){ // knurled grip (0) or knurled brass (2)
    float u=a*30., y=l.y*30.; float A=u+y, B=u-y; vec2 f=abs(fract(vec2(A,B)*.5)-.5)*4.-1.;
    vec2 sl=sign(fract(vec2(A,B)*.5)-.5); float fade=clamp(1.6-fwidth(A)*1.3,0.,1.);
    vec3 k=n+fade*.62*(et*(sl.x+sl.y)*.5+vec3(0,1,0)*(sl.x-sl.y)*.5); k=normalize(k); float gr=smoothstep(-1.,-.55,min(f.x,f.y));
    if(mat<.5){ float F=.045+.5*pow(1.-max(dot(k,-v),0.),5.); col=vec3(.012,.013,.016)*uWall+env(reflect(v,k),.32)*F*1.5; col*=mix(1.,mix(.25,1.,gr),fade); }
    else { col=metal(k,v,brass,.22)*mix(1.,mix(.35,1.,gr),fade); }
  } else if(mat>3.5){ // black lacquer
    float F=.05+.95*pow(1.-max(dot(n,-v),0.),5.); col=vec3(.010,.011,.014)*uWall+env(reflect(v,n),.06)*F; ao=mix(.5,1.,smoothstep(0.,.06,l.y));
  } else if(mat<1.5){ // polished or turned brass
    vec3 k=normalize(n+vec3(0,1,0)*.05*sin(l.y*420.)*clamp(1.-fwidth(l.y)*120.,0.,1.)); col=metal(k,v,brass,.10); }
  else { // satin black face, spun, with an inlaid brass pointer
    float g=(vn(vec2(r*170.,1.))-.5)*.16; vec3 k=normalize(n+er*g*clamp(1.-fwidth(r)*70.,0.,1.));
    // spun metal stretches highlights across the grooves
    vec3 rf=reflect(v,k); float an=pow(max(1.-abs(dot(normalize(rf+vec3(-.25,.75,-.55)*.9),et)),0.),22.);
    col=vec3(.016,.017,.021)*uWall+env(rf,.5)*.055+an*.30*(.3+.7*uWall);
    float aa=fwidth(l.x)+.004; float ln=smoothstep(.030+aa,.030,abs(l.x))*smoothstep(-.86-aa,-.86,l.z)*smoothstep(-.34+aa,-.34,l.z);
    float ed=smoothstep(.012,.030,abs(l.x)); col=mix(col,metal(normalize(n+R*vec3(sign(l.x)*ed*.5,0.,0.)),v,brass,.12)*1.1,ln);
    ao=mix(.55,1.,smoothstep(.90,.80,r));
  }
  vec2 cu=(w.xz-vec2(0.,(w.y-FY)*.7)-uCR.xz)/(uCR.yw-uCR.xz); vec3 ca=texture(uCau,cu).rgb;
  col=col*ao+ca*max(n.y,0.)*(mat>2.5?.10:.28);
  col+=uHot*uAcc*.03;
  o=vec4(sqrt(clamp(col*.8,0.,1.)),1.); }`;

// ---------- the bottle ----------
export const bottleFS = head + `in vec2 uv; out vec4 o;
#define DETAIL
#define MS 26
#define PB 5
#define QS 7
${noise}${room}${glass}
uniform mat3 uCam; uniform vec3 uEye; uniform vec2 uFov,uShift; uniform mat4 uVP; uniform sampler2D uBack,uLabel; uniform float uPress,uCap,uLab,uUp,uPeel; uniform vec2 uJit;
vec3 look(vec3 p, vec3 d, float dv){ // what does this ray of light see in the room?
  vec3 e=env(d,.02+min(dv*.8,.5));
  float tw=d.z<-.01?(WZ-p.z)/d.z:1e4, tf=d.y<-.01?(FY-p.y)/d.y:1e4, t=min(tw,tf); if(t>30.) return e;
  vec4 c=uVP*vec4(p+d*t,1.); vec2 u=c.xy/c.w*.5+.5; vec2 k=smoothstep(vec2(-.06),vec2(.03),u)*smoothstep(vec2(1.06),vec2(.97),u);
  vec3 s=textureLod(uBack,clamp(u,.002,.998),clamp(log2(dv*t*uVP[1][1]/9.*.25*float(textureSize(uBack,0).y))-.5,0.,7.)).rgb; s=s*s/.8; return mix(e,s,k.x*k.y*smoothstep(-.0,-.25,min(d.z,d.y))); }
float cyl(vec3 p,float r,float h,float b){ vec2 q=vec2(length(p.xz)-r+b,abs(p.y)-h+b); return length(max(q,0.))+min(max(q.x,q.y),0.)-b; }
vec2 mMap(vec3 p){ // brass collar, stem, spray head, cap
  p.y-=uLift; float tb=1e3; if(uLift>.001) tb=max(length(p.xz)-.021,max(-.30-p.y,p.y-.80));
  float d=cyl(p-vec3(0,.825,0),.165,.068,.012); d=min(d,cyl(p-vec3(0,.905,0),.118,.022,.008)); vec2 r=vec2(d,1.); if(tb<r.x) r=vec2(tb,3.);
  float y=1.045-uPress*.062; float s=cyl(p-vec3(0,.96,0),.040,.09,.004); if(s<r.x) r=vec2(s,3.);
  float h=cyl(p-vec3(0,y,0),.105,.072,.020); h=max(h,-(length(p-vec3(0,y+.150,0))-.098));
  h=max(h,-(length(vec2(p.x,p.y-y-.012))-(p.z>0.?.024:0.))+ (p.z>.06?0.:1.)); if(h<r.x) r=vec2(h,2.);
  if(uCap>.001){ float cy=1.10+pow(1.-uCap,2.)*2.4+uUp; float c=cyl(p-vec3(0,cy,0),.172,.215,.016); if(c<r.x) r=vec2(c,4.); }
  return r; }
vec3 mN(vec3 p){ const vec2 e=vec2(1,-1)*.0012; return normalize(e.xyy*mMap(p+e.xyy).x+e.yyx*mMap(p+e.yyx).x+e.yxy*mMap(p+e.yxy).x+e.xxx*mMap(p+e.xxx).x); }
vec3 mCol(vec3 p, vec3 rd, float id){
  vec3 n=mN(p); p.y-=uLift; vec3 brass=vec3(.90,.64,.31); float r=.08, dark=1.; float a=atan(p.x,p.z);
  if(id<1.5){ float u=a*26., y=p.y*92.; vec2 f=fract(vec2(u+y,u-y)*.5)-.5; vec2 s=sign(f); float side=smoothstep(.5,.1,abs(n.y))*step(abs(p.y-.822),.045);
      float fd=clamp(1.5-fwidth(u)*1.2,0.,1.)*side; vec3 et=vec3(cos(a),0,-sin(a)); n=normalize(n+fd*.55*(et*(s.x+s.y)*.5+vec3(0,1,0)*(s.x-s.y)*.5)); dark=mix(1.,mix(.4,1.,smoothstep(0.,.2,min(abs(f.x),abs(f.y)))),fd); r=.16; }
  else if(id>3.5){ n=normalize(n+vec3(0,1,0)*.03*sin(p.y*520.)*clamp(1.-fwidth(p.y)*160.,0.,1.)); r=.14; }
  if(id>1.5&&id<2.5&&p.z>.04&&length(vec2(p.x,p.y-(1.045-uPress*.062)-.012))<.027) dark=.12;
  dark*=mix(mix(.45,1.,smoothstep(.75,.80,p.y)),1.,min(uLift*4.,1.)); if(id>2.5&&id<3.5&&p.y<.76){ brass=vec3(.72,.74,.76); } if(id<3.5) dark*=1.-.55*uCap*(1.-smoothstep(0.,.3,uUp));
  return metal(uR*n,uR*rd,brass,r)*dark; }
void main(){
  vec2 q=(uv+uJit)*2.-1.; vec3 wd=normalize(uCam*vec3((q-uShift)*uFov,-1.)); mat3 I=transpose(uR);
  vec3 ro=I*(uEye-uC), rd=I*wd; vec4 back=texture(uBack,uv); o=vec4(back.rgb,1.);
  vec3 col=back.rgb*back.rgb/.8; float px=uFov.y*2./float(textureSize(uBack,0).y);
  // brass
  float tm=1e4,cm=0.; vec3 cM=vec3(0.);
  { vec3 b0=vec3(-.19,.74,-.19),b1=vec3(.19,4.6,.19); vec3 a=(b0-ro)/rd,b=(b1-ro)/rd; vec3 lo=min(a,b),hi=max(a,b); float t0=max(lo.x,max(lo.y,lo.z)),t1=min(hi.x,min(hi.y,hi.z));
    if(t1>t0){ float t=t0,mn=1e3,mt=t0; vec2 r; for(int i=0;i<52;i++){ r=mMap(ro+rd*t); float c=r.x/(px*t); if(c<mn){mn=c;mt=t;} if(r.x<.0006||t>t1) break; t+=r.x*.9; }
      cm=clamp(1.-mn*.9,0.,1.); if(t>t1&&cm<.02) cm=0.; if(cm>0.){ tm=mt; vec3 p=ro+rd*mt; cM=mCol(p,rd,mMap(p).y); } } }
  // glass
  vec3 a=(-OB*1.01-ro)/rd,b=(OB*1.01-ro)/rd; vec3 lo=min(a,b),hi=max(a,b); float t0=max(lo.x,max(lo.y,lo.z)),t1=min(hi.x,min(hi.y,hi.z));
  float cov=0.,F=0.; vec3 p0=vec3(0.),n0=vec3(0,0,1),p=vec3(0.),d=rd,n=n0,T=vec3(1.),gl=vec3(0.); bool out_=false;
  if(t1>t0){ float t=t0,mn=1e3,mt=t0; for(int i=0;i<36;i++){ float q=sdO(ro+rd*t); float c=q/(px*t); if(c<mn){mn=c;mt=t;} if(q<.0008||t>t1) break; t+=q; }
    cov=clamp(1.-mn*.9,0.,1.);
    if(cov>0.){ p=ro+rd*mt; n=nO(p); p0=p; n0=n; F=.04+.96*pow(1.-max(dot(n,-rd),0.),5.); d=refract(rd,n,1./IG); p-=n*.004; out_=path(p,d,n,T,gl); } }
  // where neighbouring rays fly apart, average the room instead of picking one speck of it
  vec3 e1=out_?refract(d,-n,IG):d; if(dot(e1,e1)<.1) e1=d; float dv=length(max(abs(dFdx(e1)),abs(dFdy(e1)))); vec3 Td=fwidth(T);
  if(cov>0.){ vec3 c, rf=env(uR*reflect(rd,n0),.03)*F;
    if(out_){ float ds=.016/(1.+dv*12.); vec3 e0=refract(d,-n,IG-ds),e2=refract(d,-n,IG+ds); if(dot(e0,e0)<.1) e0=e1; if(dot(e2,e2)<.1) e2=e1;
      vec3 w=uR*p+uC; c=vec3(look(w,uR*e0,dv).r,look(w,uR*e1,dv).g,look(w,uR*e2,dv).b); }
    else c=env(uR*d,.35)*.5;
    c=c*T+gl*uWall;
    if(uLab>0.&&uPeel<.002&&n0.z>.9){ vec2 u=(p0.xy-vec2(0.,-.545))/vec2(.88,.275)+.5; vec2 k=step(vec2(0.),u)*step(u,vec2(1.)); if(k.x*k.y>0.){ vec4 lb=textureLod(uLabel,vec2(u.x,1.-u.y),0.6); float show=smoothstep(u.x*.6,u.x*.6+.4,uLab);
        float fib=(fbm(p0.xy*90.)-.5)*.05; float ed=min(min(u.x,1.-u.x)*3.2,min(u.y,1.-u.y)); c=mix(c,(lb.rgb*lb.rgb*.93+fib)*(uWall+uKey*.16*smoothstep(.5,.05,uWall.r))*mix(.82,1.,smoothstep(0.,.05,ed)),show); rf*=1.-.8*show; } }
    c=c*(1.-F)+rf; col=mix(col,c,cov); }
  if(cm>0.) col=mix(col,cM,cm);
  if(uPeel>.002){ // the label, lifting from its lower edge and drifting forward
    vec2 c0=vec2(-.10*uPeel,-.545-.06*uPeel); float t=(OB.z-ro.z)/rd.z; vec2 u=vec2(0.); float bend=sin(min(uPeel*1.6,1.)*3.1416)*.55+.10*uPeel;
    float slope=0.; for(int i=0;i<6;i++){ vec3 p=ro+rd*t; u=(p.xy-c0)/vec2(.88,.275)+.5; float e=1.-u.y+.35*u.x; slope=bend*e; float z=OB.z+.004+uPeel*.62+bend*e*e*.28+.02*uPeel*sin(u.x*4.); t=(z-ro.z)/rd.z; }
    float aa=fwidth(u.x)*1.2, ab=fwidth(u.y)*1.2; float rag=(vn(u*vec2(110.,40.))-.5)*.010; float cv=smoothstep(-aa,aa,u.x+rag)*smoothstep(-aa,aa,1.-u.x+rag)*smoothstep(-ab,ab,u.y+rag*2.)*smoothstep(-ab,ab,1.-u.y+rag*2.);
    float soft=smoothstep(-.12,.10,u.x)*smoothstep(1.12,.9,u.x)*smoothstep(-.55,.1,u.y)*smoothstep(1.2,.7,u.y);
    col*=1.-.22*soft*min(uPeel*3.,1.)*(1.-cv);
    if(cv>0.){ vec3 lb=textureLod(uLabel,vec2(u.x,1.-u.y),.6).rgb; float fib=(fbm(u*vec2(60.,20.))-.5)*.07; vec3 n=normalize(uR*vec3(-.05,-slope*.9,1.)); float li=.80+.28*n.y+.10*n.z; vec3 pc=(lb*lb*.95+fib)*(uWall*li+uKey*.05+env(n,.5)*.06); col=mix(col,pc,cv); } }
  o=vec4(sqrt(clamp(col*.8,0.,1.)),1.);
}`;

// ---------- raw materials: painted shapes, drawn small, then set in the scene with a lens blur ----------
export const plantVS = `#version 300 es
precision highp float;
layout(location=0) in vec4 p; layout(location=1) in vec4 n; layout(location=2) in vec4 c;
uniform mat3 uRot,uCam; out vec3 N; out vec4 C; out float g; out vec3 l;
void main(){ vec3 w=uRot*p.xyz; N=uRot*n.xyz; C=c; g=n.w; l=p.xyz; vec3 v=transpose(uCam)*w; gl_Position=vec4(v.xy*.80,-v.z*.45,1.); }`;
export const plantFS = head + `in vec3 N; in vec4 C; in float g; in vec3 l; out vec4 o;
${noise}${room}
uniform mat3 uCam; uniform vec3 uL; uniform float uKind;
void main(){ vec3 n=normalize(N), v=-uCam[2]; if(!gl_FrontFacing) n=-n; vec3 L=-normalize(uL); float ao=C.a; vec3 c=pow(C.rgb,vec3(2.2)); float d=dot(n,L), F=.04+.96*pow(1.-max(dot(n,-v),0.),5.)*(.2+.8*g);
  vec3 sky=uWall*(.50+.32*n.y+.18*abs(n.x))+uKey*.05; vec3 col=c*(sky*mix(.35,1.,ao)+uKey*.75*max(d,0.)*mix(.5,1.,ao)); float ro=1.-g;
  if(uKind>1.5){ // resin: light goes in, turns gold, comes out somewhere else
    vec3 r=refract(v,normalize(n+.25*(vec3(vn(l.xy*7.),vn(l.yz*7.),vn(l.zx*7.))-.5)),1./1.54); float th=.45+.75*max(dot(n,-v),0.); vec3 ab=exp(-vec3(.12,1.05,4.2)*th*(1.1+1.3*vn(l.xy*3.+l.z))); float cr=smoothstep(.8,.3,g);
    vec3 in_=env(r,.18)*ab*1.15+uKey*ab*(.05+.45*pow(max(dot(v,-L)*.5+.5,0.),3.))+uKey*vec3(.9,.36,.05)*pow(1.-max(dot(n,-v),0.),2.)*.25; col=mix(in_,col,cr*.8); ro=.08; }
  else if(uKind>.5) col+=c*vec3(1.25,1.2,.55)*uKey*max(-d,0.)*.85; // leaf: lit through from behind
  col+=env(reflect(v,n),ro*.6)*F*mix(.3,1.,ao)*(.25+.75*g);
  o=vec4(sqrt(clamp(col*.8,0.,1.)),1.); }`;
export const cardVS = `#version 300 es
precision highp float;
uniform mat4 uVP; uniform mat3 uCam; uniform vec3 uAt; uniform float uSize; uniform vec4 uTile; out vec2 t; out vec2 q;
void main(){ q=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.; t=uTile.xy+(q*.5+.5)*uTile.zw; gl_Position=uVP*vec4(uAt+(uCam[0]*q.x+uCam[1]*q.y)*uSize/.80,1.); }`;
export const cardFS = head + `in vec2 t; in vec2 q; out vec4 o; uniform sampler2D uAtlas; uniform vec4 uTile; uniform float uBlur,uFade;
void main(){ vec4 s=vec4(0.); float ld=clamp(log2(uBlur*float(textureSize(uAtlas,0).x)*.55+1.),0.,4.); vec2 a=uTile.xy+.004,b=uTile.xy+uTile.zw-.004;
  for(int i=0;i<16;i++){ float r=sqrt((float(i)+.5)/16.)*uBlur, k=float(i)*2.39996; vec2 u=t+vec2(cos(k),sin(k))*r*vec2(1.,uTile.w/uTile.z); vec4 c=textureLod(uAtlas,clamp(u,a,b),ld); s+=c; }
  o=s/16.*uFade; }`;

// ---------- the last pane: condensation over the whole view ----------
export const postFS = head + `in vec2 uv; out vec4 o;
${noise}
uniform sampler2D uScene,uFog,uNotes; uniform vec2 uRes; uniform float uT,uNoteOn; uniform vec3 uTint,uInk,uWall; uniform float uAny;
vec3 dec(vec3 c){ return c*c/.8; }
// beads of water: normal in xy, coverage in z
vec3 beads(vec2 p, float k, float seed){ vec2 id=floor(p),f=fract(p); vec3 r=vec3(0.); vec2 h=h22(id+seed); float s=h21(id*1.7+seed); 
  vec2 c=.24+.52*h; float rad=(.07+.17*s)*step(h21(id+seed*2.3),k); vec2 d=(f-c)/vec2(1.,1.12); float l=length(d); if(l<rad){ float z=l/rad; r=vec3(d/rad*z,smoothstep(1.,.82,z)); } return r; }
void main(){
  vec2 asp=vec2(uRes.x/uRes.y,1.); vec3 c;
  if(uAny<.001){ c=dec(texture(uScene,uv).rgb); }
  else {
    vec4 fg=texture(uFog,uv); float fog=clamp(fg.r,0.,1.), wet=clamp(fg.g,0.,1.);
    vec2 p=uv*asp; vec2 wob=vec2(vn(p*23.),vn(p*23.+7.))*.35;
    vec3 b=beads(p*30.+wob,.60*wet,1.); vec3 b2=beads(p*62.+wob*2.,.75*wet,5.); if(b.z<.5) b=mix(b,b2,b2.z);
    vec3 b3=beads(p*150.+vec2(fbm(p*31.),fbm(p*31.+5.))*6.,.8*fog,9.);
    float clear=b.z; float f=fog*(1.-clear*.85);
    vec2 n=b.xy*b.z*.055+b3.xy*b3.z*f*.012;
    vec3 sharp=dec(textureLod(uScene,uv-n,b.z*1.2).rgb);
    float L=5.2*f; vec3 bl=vec3(0.); for(int i=0;i<5;i++){ float a=float(i)*2.4+vn(p*300.)*3.; bl+=dec(textureLod(uScene,uv+vec2(cos(a),sin(a))*f*.014*sqrt(float(i)+.5)/asp,L).rgb); } bl/=5.;
    // words left on the glass, only sharp where it has been wiped
    float nt=mix(textureLod(uNotes,uv-n,0.).r,textureLod(uNotes,uv,4.5).r*.55,smoothstep(.05,.6,f))*uNoteOn*smoothstep(.02,.16,wet);
    vec3 base=mix(sharp,bl,smoothstep(0.,.35,f)); base=mix(base,uInk,nt*.92);
    float mott=.86+.28*fbm(p*7.+3.); vec3 haze=mix(vec3(.80,.82,.84)*(.25+.75*uWall),uTint*(.3+.7*uWall),.22);
    c=mix(base,haze,clamp(f*mott*.80,0.,.88)); c*=1.-.10*f*b3.z*(1.-b3.y);
    // each bead: dark lip above, bright spot
    c*=1.-b.z*.42*smoothstep(-.1,.9,b.y)-b.z*.10; c+=b.z*.55*smoothstep(.45,.05,length(b.xy-vec2(-.22,.26)))*(.4+.6*uWall);
    float e=length(vec2(dFdx(fog),dFdy(fog))); c*=1.-min(e*1.6,.12);
  }
  float m=max(c.r,max(c.g,c.b)); if(m>.93){ float k=.93+.07*(1.-exp(-(m-.93)/.07)); c=mix(c*k/m,vec3(k),.35*smoothstep(1.,2.5,m)); }
  c=mix(c*12.92,1.055*pow(max(c,1e-5),vec3(1./2.4))-.055,step(.0031308,c));
  o=vec4(c+(h21(gl_FragCoord.xy+fract(uT)*61.)-.5)/255.,1.); }`;

// ---------- fluid (Stam's stable fluids) ----------
const f = head + `in vec2 uv; out vec4 o; uniform vec2 uPx;
`;
// steady the picture: a little of the last frame, held within what its neighbours allow
export const steadyFS = head + `in vec2 uv; out vec4 o; uniform sampler2D uNow,uWas; uniform float uK;
void main(){ ivec2 p=ivec2(gl_FragCoord.xy),m=textureSize(uNow,0)-1; vec3 c=texelFetch(uNow,p,0).rgb; vec3 a=c,b=c,s=c;
  for(int y=-1;y<2;y++)for(int x=-1;x<2;x++){ if(x==0&&y==0) continue; vec3 v=texelFetch(uNow,clamp(p+ivec2(x,y),ivec2(0),m),0).rgb; a=min(a,v); b=max(b,v); s+=v; }
  s/=9.; vec3 r=(b-a)*.5; vec3 h=clamp(texelFetch(uWas,p,0).rgb,max(a,s-r),min(b,s+r)); o=vec4(mix(h,c,uK),1.); }`;

export const fluid = {
  advect: f + `uniform sampler2D uV,uS; uniform float uDt,uK; uniform vec2 uAsp;
    void main(){ vec2 p=uv-uDt*texture(uV,uv).xy/uAsp; o=texture(uS,p)*uK; }`,
  splat: f + `uniform sampler2D uS; uniform vec4 uSeg; uniform vec4 uAdd; uniform float uRad; uniform vec2 uAsp;
    void main(){ vec2 p=uv*uAsp,a=uSeg.xy*uAsp,b=uSeg.zw*uAsp,d=b-a; float h=clamp(dot(p-a,d)/max(dot(d,d),1e-7),0.,1.); float r=length(p-a-d*h); o=texture(uS,uv)+uAdd*exp(-r*r/(uRad*uRad)); }`,
  curl: f + `uniform sampler2D uV; uniform float uE,uDt;
    float w(vec2 u){ return texture(uV,u+vec2(uPx.x,0.)).y-texture(uV,u-vec2(uPx.x,0.)).y-texture(uV,u+vec2(0.,uPx.y)).x+texture(uV,u-vec2(0.,uPx.y)).x; }
    void main(){ float c=w(uv); vec2 g=vec2(abs(w(uv+vec2(0.,uPx.y)))-abs(w(uv-vec2(0.,uPx.y))),abs(w(uv-vec2(uPx.x,0.)))-abs(w(uv+vec2(uPx.x,0.)))); g/=length(g)+1e-4; o=texture(uV,uv)+vec4(clamp(g*c*uE*uDt,-.2,.2),0.,0.); }`,
  div: f + `uniform sampler2D uV; void main(){ o=vec4(.5*(texture(uV,uv+vec2(uPx.x,0.)).x-texture(uV,uv-vec2(uPx.x,0.)).x+texture(uV,uv+vec2(0.,uPx.y)).y-texture(uV,uv-vec2(0.,uPx.y)).y)); }`,
  press: f + `uniform sampler2D uP,uD; void main(){ o=vec4(.25*(texture(uP,uv+vec2(uPx.x,0.)).x+texture(uP,uv-vec2(uPx.x,0.)).x+texture(uP,uv+vec2(0.,uPx.y)).x+texture(uP,uv-vec2(0.,uPx.y)).x-texture(uD,uv).x)); }`,
  grad: f + `uniform sampler2D uP,uV; void main(){ vec2 v=texture(uV,uv).xy-vec2(texture(uP,uv+vec2(uPx.x,0.)).x-texture(uP,uv-vec2(uPx.x,0.)).x,texture(uP,uv+vec2(0.,uPx.y)).x-texture(uP,uv-vec2(0.,uPx.y)).x);
    vec2 e=smoothstep(vec2(0.),vec2(.02),uv)*smoothstep(vec2(0.),vec2(.02),1.-uv); o=vec4(v*e.x*e.y,0.,1.); }`,
  heat: f + `uniform sampler2D uS; uniform float uK; void main(){ o=vec4((texture(uS,uv).r*.6+.1*(texture(uS,uv+uPx*vec2(1,0)).r+texture(uS,uv-uPx*vec2(1,0)).r+texture(uS,uv+uPx*vec2(0,1)).r+texture(uS,uv-uPx*vec2(0,1)).r))*uK); o.r=min(o.r,1.2); }`,
  // condensation: grows from the nozzle, evaporates slowly, is wiped by the hand
  fog: f + `uniform sampler2D uS; uniform vec4 uFrom; uniform vec4 uSeg; uniform float uRad,uDry; uniform vec2 uAsp; ${noise}
    void main(){ vec4 s=texture(uS,uv); vec2 p=uv*uAsp; float r=length(p-uFrom.xy*uAsp); float edge=uFrom.z+(fbm(p*5.)-.5)*.45*min(uFrom.z*2.,1.);
      float add=uFrom.w*smoothstep(edge,edge-.30,r)*(.65+.5*fbm(p*3.+4.)); s.r=max(s.r,min(add,1.)); s.g=max(s.g,add);
      s.r=max(s.r-uDry,0.); s.g=max(s.g-uDry*.8,0.);
      if(uRad>0.){ vec2 a=uSeg.xy*uAsp,b=uSeg.zw*uAsp,d=b-a; float h=clamp(dot(p-a,d)/max(dot(d,d),1e-7),0.,1.); float q=length(p-a-d*h); float k=smoothstep(uRad*.72,uRad,q+(vn(p*60.)-.5)*uRad*.14); s.r*=k; s.g*=mix(.22,1.,k); }
      o=s; }`,
};
