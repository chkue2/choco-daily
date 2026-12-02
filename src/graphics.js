import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const PROFILES = [
  { id: 'performance', label: '성능', dpr: 1.2, pixels: 900000, samples: 8, bloom: 0, shadow: 1024, shadowHz: 15 },
  { id: 'balanced', label: '균형', dpr: 1.5, pixels: 1300000, samples: 12, bloom: .055, shadow: 2048, shadowHz: 20 },
  { id: 'high', label: '고화질', dpr: 2, pixels: 1850000, samples: 16, bloom: .075, shadow: 2048, shadowHz: 30 },
];
const VERTEX = `varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.0,1.0); }`;
const DEPTH = `
  #include <packing>
  uniform sampler2D tDepth;
  uniform float cameraNear, cameraFar;
  float viewZ(vec2 uv){return perspectiveDepthToViewZ(texture2D(tDepth,uv).x,cameraNear,cameraFar);}
`;
const AO_SHADER = `
  varying vec2 vUv;
  ${DEPTH}
  uniform mat4 inverseProjection;
  uniform vec2 projectionScale, resolution;
  uniform float sampleCount;
  vec3 positionAt(vec2 uv){
    vec4 p=inverseProjection*vec4(uv*2.0-1.0,texture2D(tDepth,uv).x*2.0-1.0,1.0);
    return p.xyz/p.w;
  }
  void main(){
    float depth=texture2D(tDepth,vUv).x;
    if(depth>=.999999){gl_FragColor=vec4(1.0);return;}
    vec3 p=positionAt(vUv);
    // 픽셀의 월드 면적에 따른 고정 임계값을 없애 가까운 벽에서도 실제 법선을 유지한다.
    vec2 texel=1.0/resolution;
    vec3 left=p-positionAt(clamp(vUv-vec2(texel.x,0.0),texel*.5,1.0-texel*.5));
    vec3 right=positionAt(clamp(vUv+vec2(texel.x,0.0),texel*.5,1.0-texel*.5))-p;
    vec3 down=p-positionAt(clamp(vUv-vec2(0.0,texel.y),texel*.5,1.0-texel*.5));
    vec3 up=positionAt(clamp(vUv+vec2(0.0,texel.y),texel*.5,1.0-texel*.5))-p;
    vec3 dx=abs(left.z)<abs(right.z)?left:right;
    vec3 dy=abs(down.z)<abs(up.z)?down:up;
    vec3 gradient=cross(dx,dy);
    float normalLength=length(gradient);
    if(normalLength<1.e-12){gl_FragColor=vec4(1.0);return;}
    vec3 normal=gradient/normalLength;
    if(dot(normal,-p)<0.0)normal=-normal;
    float radius=.38, occlusion=0.0;
    vec2 screenRadius=min(vec2(.12),projectionScale*radius/max(.1,-p.z));
    float noise=fract(52.9829189*fract(dot(floor(vUv*resolution),vec2(.06711056,.00583715))));
    for(int i=0;i<16;i++){
      if(float(i)>=sampleCount)break;
      float angle=float(i)*2.399963+noise*6.283185;
      float ring=sqrt((float(i)+.5)/sampleCount);
      vec2 uv=vUv+vec2(cos(angle),sin(angle))*screenRadius*ring;
      if(uv.x<=0.0||uv.x>=1.0||uv.y<=0.0||uv.y>=1.0)continue;
      if(texture2D(tDepth,uv).x>=.999999)continue;
      vec3 delta=positionAt(uv)-p;float distance=length(delta);
      // 같은 평면의 깊이 양자화 오차는 접촉 그림자로 취급하지 않는다 (단위: m).
      float separation=max(0.0,dot(normal,delta)-.004);
      float horizon=max(0.0,separation/max(distance,.001)-.055);
      occlusion+=horizon*(1.0-smoothstep(radius*.12,radius,distance));
    }
    float ao=clamp(1.0-occlusion/sampleCount*2.6,.38,1.0);
    gl_FragColor=vec4(vec3(ao),1.0);
  }
`;
const AO_BLUR = `
  varying vec2 vUv;
  ${DEPTH}
  uniform sampler2D tInput; uniform vec2 direction;
  void main(){
    float center=viewZ(vUv),sum=0.0,weights=0.0;
    for(int i=-2;i<=2;i++){
      vec2 uv=clamp(vUv+direction*float(i),vec2(.001),vec2(.999));
      float weight=exp(-float(i*i)*.4)*exp(-abs(viewZ(uv)-center)*18.0);
      sum+=texture2D(tInput,uv).r*weight;weights+=weight;
    }
    gl_FragColor=vec4(vec3(sum/max(weights,.0001)),1.0);
  }
`;
const BRIGHT = `
  varying vec2 vUv; uniform sampler2D tInput;
  void main(){
    vec3 color=texture2D(tInput,vUv).rgb;
    float brightness=max(color.r,max(color.g,color.b));
    float knee=clamp((brightness-1.8)/1.2,0.0,1.0);
    float contribution=max(brightness-2.4,knee*knee*.6)/max(brightness,.0001);
    gl_FragColor=vec4(color*contribution,1.0);
  }
`;
const BLOOM_BLUR = `
  varying vec2 vUv;uniform sampler2D tInput;uniform vec2 direction;
  void main(){
    vec3 color=texture2D(tInput,vUv).rgb*.227027;
    color+=(texture2D(tInput,vUv+direction*1.384615).rgb+texture2D(tInput,vUv-direction*1.384615).rgb)*.316216;
    color+=(texture2D(tInput,vUv+direction*3.230769).rgb+texture2D(tInput,vUv-direction*3.230769).rgb)*.070270;
    gl_FragColor=vec4(color,1.0);
  }
`;
const GRADE = `
  varying vec2 vUv;
  ${DEPTH}
  uniform sampler2D tScene,tAO,tBloom;
  uniform vec2 aoSize;uniform float bloomStrength;
  float upsampleAO(){
    float center=viewZ(vUv),sum=0.0,weights=0.0;
    vec2 grid=vUv*aoSize-.5,base=(floor(grid)+.5)/aoSize,f=fract(grid);
    for(int y=0;y<2;y++)for(int x=0;x<2;x++){
      vec2 offset=vec2(float(x),float(y));vec2 uv=clamp(base+offset/aoSize,vec2(.001),vec2(.999));
      vec2 spatial=mix(vec2(1.0)-f,f,offset);
      float weight=spatial.x*spatial.y*exp(-abs(viewZ(uv)-center)*24.0);
      sum+=texture2D(tAO,uv).r*weight;weights+=weight;
    }
    return weights>.0001?sum/weights:1.0;
  }
  void main(){
    vec3 color=texture2D(tScene,vUv).rgb;
    float ao=upsampleAO();color*=mix(1.0,ao,.8);
    color+=texture2D(tBloom,vUv).rgb*bloomStrength;
    color*=vec3(1.018,1.0,.985);
    float luminance=dot(color,vec3(.2126,.7152,.0722));
    color=mix(vec3(luminance),color,.96);
    color=max(vec3(0.0),(color-vec3(.18))*1.035+vec3(.18));
    vec2 center=vUv-.5;float vignette=1.0-.065*smoothstep(.08,.5,dot(center,center));
    gl_FragColor=vec4(color*vignette,1.0);
  }
`;

export function createGraphics({ renderer, scene, camera, sunlight, onStats, onFallback }) {
  let preference='auto', tier=2, width=1, height=1, ratio=1, enabled=true, failed=false, needsTargetCheck=true;
  let windowStart=0, frames=0, warmStart=0, lowTime=0, highTime=0, cooldownUntil=0, lastShadow=0;
  try { const saved=localStorage.getItem('choco-graphics');if(saved==='auto'||PROFILES.some(p=>p.id===saved))preference=saved; } catch {}
  if(preference!=='auto')tier=PROFILES.findIndex(p=>p.id===preference);
  const hdr=renderer.extensions.has('EXT_color_buffer_float');
  const colorType=hdr?THREE.HalfFloatType:THREE.UnsignedByteType;
  const target=(type=colorType,depth=false)=>new THREE.WebGLRenderTarget(1,1,{type,format:THREE.RGBAFormat,minFilter:THREE.LinearFilter,magFilter:THREE.LinearFilter,depthBuffer:depth,stencilBuffer:false});
  const sceneTarget=target(colorType,true);
  sceneTarget.depthTexture=new THREE.DepthTexture(1,1,THREE.UnsignedIntType);
  const aoA=target(THREE.UnsignedByteType),aoB=target(THREE.UnsignedByteType);
  const bloomA=target(),bloomB=target(),graded=target(),display=target(THREE.UnsignedByteType);
  const output=new OutputPass();
  const fxaa=new THREE.ShaderMaterial({uniforms:THREE.UniformsUtils.clone(FXAAShader.uniforms),vertexShader:FXAAShader.vertexShader,fragmentShader:FXAAShader.fragmentShader,depthTest:false,depthWrite:false,toneMapped:false});
  const common={tDepth:{value:sceneTarget.depthTexture},cameraNear:{value:camera.near},cameraFar:{value:camera.far}};
  function material(fragmentShader,uniforms){return new THREE.ShaderMaterial({vertexShader:VERTEX,fragmentShader,uniforms,depthTest:false,depthWrite:false,toneMapped:false});}
  const ao=material(AO_SHADER,{...common,inverseProjection:{value:new THREE.Matrix4()},projectionScale:{value:new THREE.Vector2()},resolution:{value:new THREE.Vector2()},sampleCount:{value:16}});
  const aoBlur=material(AO_BLUR,{...common,tInput:{value:null},direction:{value:new THREE.Vector2()}});
  const bright=material(BRIGHT,{tInput:{value:sceneTarget.texture}});
  const bloomBlur=material(BLOOM_BLUR,{tInput:{value:null},direction:{value:new THREE.Vector2()}});
  const grade=material(GRADE,{...common,tScene:{value:sceneTarget.texture},tAO:{value:aoA.texture},tBloom:{value:bloomA.texture},aoSize:{value:new THREE.Vector2()},bloomStrength:{value:.075}});
  const quad=new FullScreenQuad(ao);
  const pmrem=new THREE.PMREMGenerator(renderer),environment=new RoomEnvironment();
  const environmentTarget=pmrem.fromScene(environment,.04);
  scene.environment=environmentTarget.texture;scene.environmentIntensity=.65;
  environment.dispose();pmrem.dispose();
  renderer.toneMapping=THREE.AgXToneMapping;renderer.toneMappingExposure=1.08;
  renderer.shadowMap.autoUpdate=false;renderer.shadowMap.needsUpdate=true;

  function resetMetrics(){windowStart=0;frames=0;warmStart=0;lowTime=0;highTime=0;}
  function resize(cssWidth=width,cssHeight=height,reset=true){
    width=Math.max(1,cssWidth);height=Math.max(1,cssHeight);
    const profile=PROFILES[tier];
    ratio=Math.min(devicePixelRatio||1,profile.dpr,Math.sqrt(profile.pixels/(width*height)),renderer.capabilities.maxTextureSize/Math.max(width,height));
    renderer.setPixelRatio(ratio);renderer.setSize(width,height,false);
    const drawing=renderer.getDrawingBufferSize(new THREE.Vector2()),w=drawing.x,h=drawing.y;
    sceneTarget.setSize(w,h);graded.setSize(w,h);display.setSize(w,h);
    const aw=Math.max(1,Math.ceil(w/2)),ah=Math.max(1,Math.ceil(h/2)),bw=Math.max(1,Math.ceil(w/4)),bh=Math.max(1,Math.ceil(h/4));
    aoA.setSize(aw,ah);aoB.setSize(aw,ah);bloomA.setSize(bw,bh);bloomB.setSize(bw,bh);
    ao.uniforms.resolution.value.set(aw,ah);ao.uniforms.sampleCount.value=profile.samples;
    grade.uniforms.aoSize.value.set(aw,ah);grade.uniforms.bloomStrength.value=profile.bloom;
    fxaa.uniforms.resolution.value.set(1/w,1/h);
    if(sunlight.shadow.mapSize.x!==profile.shadow){sunlight.shadow.mapSize.set(profile.shadow,profile.shadow);sunlight.shadow.map?.dispose();sunlight.shadow.map=null;}
    renderer.shadowMap.needsUpdate=true;
    needsTargetCheck=true;
    if(reset)resetMetrics();
  }
  function setPreference(value){
    if(value!=='auto'&&!PROFILES.some(p=>p.id===value))return;
    preference=value;tier=value==='auto'?2:PROFILES.findIndex(p=>p.id===value);resize();
    try{localStorage.setItem('choco-graphics',value);}catch{}
  }
  function draw(mat, destination){quad.material=mat;renderer.setRenderTarget(destination);quad.render(renderer);}
  function render(time){
    const profile=PROFILES[tier];
    if(time-lastShadow>=1000/profile.shadowHz||renderer.shadowMap.needsUpdate){renderer.shadowMap.needsUpdate=true;lastShadow=time;}
    if(!enabled||failed){renderer.setRenderTarget(null);renderer.render(scene,camera);return;}
    const oldShaderError=renderer.debug.onShaderError;
    try{
      renderer.debug.onShaderError=()=>{throw new Error('후처리 셰이더를 사용할 수 없습니다.');};
      renderer.setRenderTarget(sceneTarget);
      if(needsTargetCheck){
        const gl=renderer.getContext();
        if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw new Error('렌더 타깃을 사용할 수 없습니다.');
        needsTargetCheck=false;
      }
      renderer.render(scene,camera);
      common.cameraNear.value=camera.near;common.cameraFar.value=camera.far;
      ao.uniforms.inverseProjection.value.copy(camera.projectionMatrixInverse);
      ao.uniforms.projectionScale.value.set(camera.projectionMatrix.elements[0]*.5,camera.projectionMatrix.elements[5]*.5);
      draw(ao,aoA);
      aoBlur.uniforms.tInput.value=aoA.texture;aoBlur.uniforms.direction.value.set(1/aoA.width,0);draw(aoBlur,aoB);
      aoBlur.uniforms.tInput.value=aoB.texture;aoBlur.uniforms.direction.value.set(0,1/aoA.height);draw(aoBlur,aoA);
      if(profile.bloom>0){
        draw(bright,bloomA);
        bloomBlur.uniforms.tInput.value=bloomA.texture;bloomBlur.uniforms.direction.value.set(1/bloomA.width,0);draw(bloomBlur,bloomB);
        bloomBlur.uniforms.tInput.value=bloomB.texture;bloomBlur.uniforms.direction.value.set(0,1/bloomA.height);draw(bloomBlur,bloomA);
      }
      draw(grade,graded);
      output.render(renderer,display,graded);
      fxaa.uniforms.tDiffuse.value=display.texture;draw(fxaa,null);
    }catch(error){
      failed=true;renderer.setRenderTarget(null);renderer.debug.onShaderError=oldShaderError;
      onFallback(error.message);renderer.render(scene,camera);
    }finally{renderer.debug.onShaderError=oldShaderError;renderer.setRenderTarget(null);}
  }
  function recordFrame(time){
    if(!warmStart){warmStart=time;return;}
    if(time-warmStart<3000)return;
    if(!windowStart){windowStart=time;frames=0;return;}
    frames++;const elapsed=time-windowStart;if(elapsed<1000)return;
    const fps=frames*1000/elapsed;
    onStats({fps,profile:PROFILES[tier].label,ratio,automatic:preference==='auto',post:enabled&&!failed,hdr});
    if(preference==='auto'&&time>=cooldownUntil){
      lowTime=fps<55?lowTime+elapsed:0;highTime=fps>58.5?highTime+elapsed:0;
      if(lowTime>=3000&&tier>0){tier--;resize(width,height,false);cooldownUntil=time+6000;lowTime=highTime=0;}
      else if(highTime>=18000&&tier<2){tier++;resize(width,height,false);cooldownUntil=time+6000;lowTime=highTime=0;}
    }
    windowStart=time;frames=0;
  }
  function dispose(){
    for(const rt of [sceneTarget,aoA,aoB,bloomA,bloomB,graded,display,environmentTarget])rt.dispose();
    for(const mat of [ao,aoBlur,bright,bloomBlur,grade,fxaa])mat.dispose();quad.dispose();output.dispose();
  }
  return {resize,render,recordFrame,resetMetrics,setPreference,dispose,
    setEnabled(value){enabled=!!value;resetMetrics();},get preference(){return preference;},get failed(){return failed;}};
}
