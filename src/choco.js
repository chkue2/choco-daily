import * as THREE from 'three';
import { createChocoModel, OUTFITS, DEFAULT_OUTFIT } from './choco-model.js';
import { createNavigation } from './navigation.js';
import { floors, WALL_HEIGHT, DOOR, rooms, getRoomAt } from './layout.js';

export const COMMANDS = {
  place: '초코야, 자리로 가.', sleep: '초코야, 자러가자.', snack: '초코야, 간식 줄까?',
  come: '초코야, 일로 와.', ball: '공 던지기',
};
const RADIUS = .045;
const MOVE_SPEED = .85 * 1.5;
const AUTO_IDLE_DELAY = 3;
const COMMAND_REST_DELAY = 10;
const angleDelta = (from,to) => Math.atan2(Math.sin(to-from),Math.cos(to-from));
const OUTFIT_STORAGE_KEY = 'choco-outfit-photo-v2';

export async function createChoco({scene,camera,renderer,world,player,notify,onStatus,onModelProgress,onModelStage}) {
  const model=await createChocoModel({renderer,camera,sunlight:world.sunlight,onProgress:onModelProgress,onStage:onModelStage});
  model.root.position.set(4.55,0,7.1); scene.add(model.root);
  const nav=createNavigation(world.colliders,()=>world.doorHinge.rotation.y,{radius:.12});
  // 경로는 실제 몸 반경보다 4cm 여유를 두고 계산한다.
  const routeNav=createNavigation(world.colliders,()=>world.doorHinge.rotation.y,{radius:.16});
  let walkGoal=null,routeRetries=0;
  let pose='stand',yaw=0,desiredYaw=0,travelSpeed=0,route=null,arrival=null,jump=null,welcomed=false,watch=false,time=0;
  let groundAnchor={x:4.55,z:7.1},deferred=null,mode='idle',ballMode='none',ballAge=0,ballTouchedFloor=false,pickupDelay=0,comeRepath=0;
  let comeTarget={x:player.x,z:player.z};
  let autonomyEnabled=true,autoOwned=false,autoEligible=true,autoTimer=AUTO_IDLE_DELAY,petting=false,petStatus='';
  let statusText='',petX=0,petY=0;
  try{autonomyEnabled=localStorage.getItem('choco-autonomy')!=='off';}catch{}
  const velocity=new THREE.Vector3();
  const ball=new THREE.Mesh(new THREE.SphereGeometry(RADIUS,24,16),new THREE.MeshStandardMaterial({color:'#d39147',roughness:.75}));
  const seam=new THREE.Mesh(new THREE.TorusGeometry(RADIUS*.995,.0025,6,40),new THREE.MeshStandardMaterial({color:'#f7e4b2'}));ball.add(seam);
  ball.visible=false;ball.castShadow=true;ball.receiveShadow=true;scene.add(ball);
  const hand=new THREE.Group();hand.position.set(.25,-.29,-.55);camera.add(hand);hand.visible=false;
  const skin=new THREE.MeshStandardMaterial({color:'#ddb798',roughness:.85});
  for(const [x,y,z,sx,sy,sz] of [[0,0,0,.065,.045,.095],[-.05,.025,-.025,.025,.035,.06],[.02,-.08,.08,.045,.12,.04]]){
    const mesh=new THREE.Mesh(new THREE.SphereGeometry(1,12,8),skin);mesh.position.set(x,y,z);mesh.scale.set(sx,sy,sz);hand.add(mesh);
  }
  function status(text){statusText=text;onStatus(text);}
  function waitAfterAction(){autoEligible=true;autoTimer=autoOwned?AUTO_IDLE_DELAY:COMMAND_REST_DELAY;}
  function facingPlayer(){desiredYaw=Math.atan2(player.x-model.root.position.x,player.z-model.root.position.z);}
  function resetBall(){ballMode='none';ball.visible=false;hand.visible=false;velocity.set(0,0,0);ballTouchedFloor=false;pickupDelay=0;}
  function findWalkPath(target){
    const start={x:model.root.position.x,z:model.root.position.z},angle=world.doorHinge.rotation.y;
    if(!routeNav.canStand(target.x,target.z,angle))return null;
    if(routeNav.canStand(start.x,start.z,angle))return routeNav.findPath(start,target,angle);
    // 현재 위치가 여유 반경 안쪽이면 실제 몸 크기로 안전하게 빠져나온 뒤 연결한다.
    for(const r of [.08,.16,.24,.32])for(let i=0;i<16;i++){
      const a=i*Math.PI/8,point={x:start.x+Math.cos(a)*r,z:start.z+Math.sin(a)*r};
      if(!routeNav.canStand(point.x,point.z,angle)||!nav.lineClear(start,point,angle))continue;
      const path=routeNav.findPath(point,target,angle);
      if(path)return [point,...path];
    }
    return null;
  }
  function walkTo(target,done,{quiet=false}={}){
    const path=findWalkPath(target);
    if(!path){route=null;walkGoal=null;arrival=null;travelSpeed=0;mode='idle';pose='stand';waitAfterAction();status(quiet?'초코가 잠시 쉬고 있어요':'초코가 길을 찾지 못했어요');if(!quiet)notify('초코가 갈 수 있는 길이 없어요. 현관문을 열거나 다른 위치에서 다시 불러 주세요.');return false;}
    route=path;walkGoal={x:target.x,z:target.z};routeRetries=0;arrival=done;pose='stand';watch=false;return true;
  }
  function startJump(target,done){
    route=null;walkGoal=null;arrival=null;pose='stand';travelSpeed=0;
    desiredYaw=Math.atan2(target.x-model.root.position.x,target.z-model.root.position.z);
    jump={from:model.root.position.clone(),to:new THREE.Vector3(target.x,target.y,target.z),elapsed:0,duration:model.jumpDuration,done};
  }
  function cancelFor(next){
    route=null;walkGoal=null;arrival=null;watch=false;travelSpeed=0;resetBall();deferred=null;
    if(jump||model.root.position.y>.05){
      deferred=next;startJump({...groundAnchor,y:0},()=>{const command=deferred;deferred=null;if(command)command();});
    }else{jump=null;pose='stand';next();}
  }
  function reachableNear(point,radii=[0,.2,.35,.5,.7]){
    for(const r of radii)for(let i=0;i<(r===0?1:16);i++){
      const a=i*Math.PI/8,candidate={x:point.x+Math.cos(a)*r,z:point.z+Math.sin(a)*r};
      if(routeNav.canStand(candidate.x,candidate.z)&&findWalkPath(candidate))return candidate;
    }
    return null;
  }
  function comePoint(){
    const front=Math.atan2(-Math.sin(player.yaw),-Math.cos(player.yaw));
    for(const r of [.75,1,1.3])for(const offset of [0,.6,-.6,1.2,-1.2,Math.PI]){
      const a=front+offset,p={x:player.x+Math.sin(a)*r,z:player.z+Math.cos(a)*r};
      if(routeNav.canStand(p.x,p.z)&&findWalkPath(p))return p;
    }
    return null;
  }
  function command(id){
    if(!COMMANDS[id])return;endPetting(false);welcomed=true;autoOwned=false;autoEligible=false;autoTimer=COMMAND_REST_DELAY;
    cancelFor(()=>{
      mode=id;status(COMMANDS[id]);
      if(id==='place')walkTo({x:1.98,z:7.55},()=>{startJump({x:.95,y:.31,z:7.55},()=>{restOnBed('computer','curl','컴퓨터방에서 웅크리고 자는 중');});});
      if(id==='sleep')walkTo({x:8.3,z:7.8},()=>{startJump({x:8.18,y:.263,z:8.9},()=>{restOnBed('master','curl','안방에서 웅크리고 자는 중');});});
      if(id==='snack')walkTo({x:7.8,z:1.43},()=>{pose='sit';watch=true;mode='watch';status('냉장고 앞에서 간식 기다리는 중');waitAfterAction();});
      if(id==='come'){
        beginCome();
      }
      if(id==='ball'){ballMode='held';ball.visible=true;hand.visible=true;watch=true;pose='sit';status('손에 든 공을 던져 주세요');}
    });
  }
  function restOnBed(roomId, sleepPose, message){
    const [x,z]=rooms[roomId].entrance;
    pose=sleepPose;desiredYaw=model.getRestYaw(sleepPose,{x,z});
    watch=false;mode='rest';status(message);waitAfterAction();
  }
  function beginCome(){
    const p=comePoint();if(!p){route=null;walkGoal=null;arrival=null;travelSpeed=0;mode='idle';waitAfterAction();status('초코가 기다리는 중');notify('주변에 앉을 공간이 없어요. 조금 넓은 곳에서 불러 주세요.');return;}
    comeTarget={x:player.x,z:player.z};comeRepath=.8;
    walkTo(p,()=>{
      if(Math.hypot(player.x-model.root.position.x,player.z-model.root.position.z)>1.5){beginCome();return;}
      pose='sit';watch=true;mode='watch';status('곁에 앉아 바라보는 중');
      waitAfterAction();
    });
  }
  function endPetting(restore=true){
    if(!petting)return;
    petting=false;autoTimer=Math.max(autoTimer,AUTO_IDLE_DELAY);
    if(restore)status(petStatus);
    petStatus='';
  }
  function beginPetting(){
    if(!welcomed||jump||ballMode!=='none'||pose==='pickup'||(route&&!autoOwned))return false;
    if(autoOwned&&route){route=null;walkGoal=null;arrival=null;travelSpeed=0;pose='stand';mode='watch';watch=true;status('초코가 곁에서 쉬고 있어요');}
    petStatus=statusText;petting=true;petX=0;petY=0;autoTimer=Math.max(autoTimer,AUTO_IDLE_DELAY);
    status('쓰담쓰담, 초코가 좋아해요');return true;
  }
  function stroke(x,y){petX=THREE.MathUtils.clamp(x,-1,1);petY=THREE.MathUtils.clamp(y,-1,1);}
  function setAutonomy(enabled){
    autonomyEnabled=!!enabled;autoTimer=Math.max(autoTimer,AUTO_IDLE_DELAY);
    if(!autonomyEnabled&&autoOwned&&!jump){
      if(route){route=null;walkGoal=null;arrival=null;travelSpeed=0;pose='stand';mode='watch';watch=true;status('초코가 곁에서 쉬고 있어요');}
      if(model.root.position.y<=.05){autoOwned=false;if(mode==='auto-rest')mode='watch';}
    }
    try{localStorage.setItem('choco-autonomy',autonomyEnabled?'on':'off');}catch{}
  }
  function updateAutonomy(dt){
    if(!autonomyEnabled||!autoEligible||!welcomed||petting||route||jump||(ballMode!=='none'&&ballMode!=='paws')||getRoomAt(player.x,player.z)===null)return;
    if(!autoOwned&&mode!=='idle'&&mode!=='watch'&&mode!=='rest')return;
    autoTimer-=dt;if(autoTimer>0)return;
    autoTimer=AUTO_IDLE_DELAY;autoOwned=true;
    const action=Math.floor(Math.random()*4);
    cancelFor(()=>{
      // 가구에서 내려오는 동안 자율 행동을 껐다면 다음 산책을 시작하지 않는다.
      if(!autonomyEnabled||!autoOwned){autoOwned=false;pose='stand';watch=true;mode='watch';status('초코가 곁에서 쉬고 있어요');return;}
      if(action===0){pose='sit';watch=true;mode='auto-rest';status('초코가 앉아서 집을 둘러봐요');return;}
      const target=action===1?{x:rooms.living.target[0],z:rooms.living.target[1]}:action===2?{x:7.8,z:1.43}:{x:1.98,z:7.55};
      mode='auto-walk';status(action===3?'초코가 쉬러 가는 중':'초코가 집 안을 산책해요');
      walkTo(target,()=>{
        if(action===3)startJump({x:.95,y:.31,z:7.55},()=>{restOnBed('computer','curl','초코가 스스로 자리에 가서 쉬어요');});
        else{pose='sit';watch=true;mode='auto-rest';autoTimer=AUTO_IDLE_DELAY;status(action===2?'초코가 냉장고 앞을 살펴봐요':'초코가 거실에서 쉬고 있어요');}
      },{quiet:true});
    });
  }
  function throwBall(){
    if(ballMode!=='held')return false;
    camera.updateWorldMatrix(true,false);ball.position.copy(camera.localToWorld(new THREE.Vector3(.25,-.2,-.62)));
    const direction=new THREE.Vector3();camera.getWorldDirection(direction);direction.y=THREE.MathUtils.clamp(direction.y+.3,.18,.65);direction.normalize();
    velocity.copy(direction.multiplyScalar(4.6));ballMode='flying';hand.visible=false;ballAge=0;ballTouchedFloor=false;pose='stand';watch=true;status('공이 바닥에 떨어지기를 기다리는 중');return true;
  }
  function fetchBall(){
    const point=reachableNear(ball.position,[.34,.28,.42,.18,0,.6]);
    if(!point){ballMode='held';hand.visible=true;status('다시 던져 주세요');notify('초코가 공에 닿을 수 없어요. 열린 바닥 쪽으로 다시 던져 주세요.');return;}
    ballMode='fetch';mode='fetch';status('공을 가지러 가는 중');
    if(!walkTo(point,()=>{
      desiredYaw=Math.atan2(ball.position.x-model.root.position.x,ball.position.z-model.root.position.z);
      pose='pickup';mode='pickup';pickupDelay=model.pickupAttachTime+Math.abs(angleDelta(yaw,desiredYaw))/3+.25;status('고개를 숙여 공을 무는 중');
    })){ballMode='held';hand.visible=true;}
  }
  function collideBox(box){
    const p=ball.position;
    const near=new THREE.Vector3(THREE.MathUtils.clamp(p.x,box.x1,box.x2),THREE.MathUtils.clamp(p.y,box.y1??0,box.y2??WALL_HEIGHT),THREE.MathUtils.clamp(p.z,box.z1,box.z2));
    const normal=p.clone().sub(near),distance=normal.length();if(distance>=RADIUS)return;
    if(distance>.00001){normal.divideScalar(distance);p.addScaledVector(normal,RADIUS-distance+.0001);}
    else{
      const faces=[[Math.abs(p.x-box.x1),-1,0,0],[Math.abs(p.x-box.x2),1,0,0],[Math.abs(p.y-(box.y1??0)),0,-1,0],[Math.abs(p.y-(box.y2??WALL_HEIGHT)),0,1,0],[Math.abs(p.z-box.z1),0,0,-1],[Math.abs(p.z-box.z2),0,0,1]].sort((a,b)=>a[0]-b[0]);
      normal.set(faces[0][1],faces[0][2],faces[0][3]);p.addScaledVector(normal,faces[0][0]+RADIUS+.0001);
    }
    const impact=velocity.dot(normal);if(impact<0)velocity.addScaledVector(normal,-impact*1.55);
  }
  function stepBall(dt){
    ballAge+=dt;
    const steps=Math.max(1,Math.ceil(dt/.006));
    for(let i=0;i<steps;i++){
      const step=dt/steps;velocity.y-=9.81*step;ball.position.addScaledVector(velocity,step);
      for(const collider of world.colliders)collideBox(collider);
      // 문짝의 회전각을 따라 로컬 좌표에서 충돌 처리한다.
      const angle=world.doorHinge.rotation.y,cos=Math.cos(angle),sin=Math.sin(angle);
      const saved=ball.position.clone(),savedVelocity=velocity.clone();
      ball.position.set(cos*(saved.x-DOOR.x1)-sin*(saved.z-DOOR.z),saved.y,sin*(saved.x-DOOR.x1)+cos*(saved.z-DOOR.z));
      velocity.set(cos*savedVelocity.x-sin*savedVelocity.z,savedVelocity.y,sin*savedVelocity.x+cos*savedVelocity.z);
      collideBox({x1:.02,x2:DOOR.x2-DOOR.x1-.02,z1:-.04,z2:.04,y1:0,y2:2.08});
      const local=ball.position.clone(),localVelocity=velocity.clone();
      ball.position.set(DOOR.x1+cos*local.x+sin*local.z,local.y,DOOR.z-sin*local.x+cos*local.z);
      velocity.set(cos*localVelocity.x+sin*localVelocity.z,localVelocity.y,-sin*localVelocity.x+cos*localVelocity.z);
      const onFloor=floors.some(f=>ball.position.x>=f.x1&&ball.position.x<=f.x2&&ball.position.z>=f.z1&&ball.position.z<=f.z2);
      if(!onFloor){ballMode='held';hand.visible=true;status('집 안쪽으로 다시 던져 주세요');return;}
      if(ball.position.y>WALL_HEIGHT-RADIUS){ball.position.y=WALL_HEIGHT-RADIUS;velocity.y=-Math.abs(velocity.y)*.5;}
      if(ball.position.y<RADIUS){
        ball.position.y=RADIUS;velocity.y=Math.abs(velocity.y)<.4?0:Math.abs(velocity.y)*.52;velocity.x*=.78;velocity.z*=.78;ballTouchedFloor=true;
      }
      if(ball.position.y<=RADIUS+.005){velocity.x*=Math.exp(-step*3);velocity.z*=Math.exp(-step*3);}
    }
    ball.rotation.x+=velocity.z*dt/RADIUS;ball.rotation.z-=velocity.x*dt/RADIUS;
    if(ballTouchedFloor&&ball.position.y<RADIUS+.01&&velocity.length()<.25){velocity.set(0,0,0);fetchBall();}
    else if(ballAge>9){ballMode='held';hand.visible=true;status('다시 던져 주세요');notify('공이 가구 위에 멈췄어요. 바닥 쪽으로 다시 던져 주세요.');}
  }
  function update(dt){
    time+=dt;let moving=false,jumpPhase=null,airborne=false;
    if(mode==='come'&&route&&!jump){
      comeRepath-=dt;
      if(comeRepath<=0&&Math.hypot(player.x-comeTarget.x,player.z-comeTarget.z)>.4)beginCome();
    }
    if(!welcomed&&world.doorHinge.rotation.y<-1.4&&player.x<2.56&&player.z>3.72&&player.z<4.84){
      welcomed=true;mode='greet';status('초코가 마중 나오는 중');
      const target=reachableNear({x:1.96,z:4.58});
      if(target)walkTo(target,()=>{mode='watch';pose='stand';watch=true;autoTimer=AUTO_IDLE_DELAY;status('초코가 반갑게 꼬리를 흔들어요');});
      else{mode='watch';watch=true;autoTimer=AUTO_IDLE_DELAY;status('초코가 거실에서 기다리고 있어요');}
    }
    updateAutonomy(dt);
    if(jump){
      jump.elapsed+=dt;const t=Math.min(1,jump.elapsed/jump.duration),flight=THREE.MathUtils.clamp((t-.15)/.65,0,1);
      jumpPhase=t;airborne=flight>0&&flight<1;
      // 준비 동작 → 포물선 도약 → 착지 후 다리로 충격을 받는 시간.
      model.root.position.lerpVectors(jump.from,jump.to,flight);
      const apex=.25+Math.abs(jump.to.y-jump.from.y)*.25;
      model.root.position.y+=4*apex*flight*(1-flight);moving=true;
      if(t===1){const done=jump.done;jump=null;done();}
    }else if(route){
      const p=route[0],dx=p.x-model.root.position.x,dz=p.z-model.root.position.z,distance=Math.hypot(dx,dz);
      if(distance<.008){
        model.root.position.x=p.x;model.root.position.z=p.z;groundAnchor={x:p.x,z:p.z};route.shift();
        if(!route.length){route=null;walkGoal=null;travelSpeed=0;const done=arrival;arrival=null;done();}
      }
      else{
        desiredYaw=Math.atan2(dx,dz);
        const turnFactor=Math.max(0,Math.cos(angleDelta(yaw,desiredYaw)));
        const maxSpeed=autoOwned ? .62 : MOVE_SPEED;
        const desiredSpeed=Math.min(maxSpeed,route.length===1?Math.sqrt(2*2.2*distance):maxSpeed)*turnFactor;
        travelSpeed+=THREE.MathUtils.clamp(desiredSpeed-travelSpeed,-dt*3,dt*2.2);
        const step=Math.min(distance,dt*travelSpeed);
        const nx=model.root.position.x+dx/distance*step,nz=model.root.position.z+dz/distance*step;
        if(nav.lineClear({x:model.root.position.x,z:model.root.position.z},{x:nx,z:nz},world.doorHinge.rotation.y)){
          model.root.position.set(nx,0,nz);groundAnchor={x:nx,z:nz};moving=step>.00001;
        }else{
          travelSpeed=0;
          const retry=walkGoal&&routeRetries<2?findWalkPath(walkGoal):null;
          if(retry){route=retry;routeRetries++;}
          else{route=null;walkGoal=null;arrival=null;mode='idle';waitAfterAction();status('초코가 길이 열리기를 기다려요');if(!autoOwned)notify('초코의 길이 막혔어요. 문을 열고 명령을 다시 눌러 주세요.');}
        }
      }
    }
    if(watch&&!moving&&!petting)facingPlayer();
    if(mode==='pickup'){
      pickupDelay-=dt;
      if(pickupDelay<=0){
        ballMode='mouth';mode='fetch';status('공을 물고 소파로 가는 중');
        walkTo({x:4.05,z:7.9},()=>{startJump({x:3.3,y:.56,z:7.95},()=>{desiredYaw=0;pose='prone';mode='rest';ballMode='paws';status('소파에서 공을 안고 쉬는 중');waitAfterAction();});});
      }
    }
    const turn=angleDelta(yaw,desiredYaw)*(1-Math.exp(-dt*(watch?5:7)));
    yaw+=THREE.MathUtils.clamp(turn,-dt*3.8,dt*3.8);
    model.animate(dt,time,{pose,moving,yaw,airborne,jumpPhase,petting:petting?{x:petX,y:petY}:null,pickupTime:mode==='pickup'?Math.max(0,model.pickupAttachTime-pickupDelay):0,lookAt:watch?{x:player.x,y:1.62,z:player.z}:null});
    model.root.updateWorldMatrix(true,true);
    if(ballMode==='flying')stepBall(dt);
    if(ballMode==='mouth'){model.getMouthPosition(ball.position);ball.position.y=Math.max(ball.position.y,model.root.position.y+RADIUS);}
    if(ballMode==='paws')model.getPawsPosition(ball.position);
  }
  function syncHand(isWalk){
    hand.visible=ballMode==='held'&&isWalk;
    if(ballMode==='held'){ball.visible=isWalk;if(isWalk){camera.updateWorldMatrix(true,false);ball.position.copy(camera.localToWorld(new THREE.Vector3(.25,-.2,-.62)));}}
    else if(ballMode!=='none')ball.visible=true;
  }
  function setOutfit(id){model.setOutfit(id);try{localStorage.setItem(OUTFIT_STORAGE_KEY,model.outfit);}catch{}notify(`${OUTFITS.find(o=>o.id===model.outfit).name}(으)로 갈아입었어요.`);}
  try{
    const saved=localStorage.getItem(OUTFIT_STORAGE_KEY),legacy=localStorage.getItem('choco-outfit');
    // 기존 임시 기본옷만 사진의 나시로 전환. 다른 옷을 고른 기록은 유지한다.
    model.setOutfit(saved??(legacy&&legacy!=='stripes'?legacy:DEFAULT_OUTFIT));
    localStorage.setItem(OUTFIT_STORAGE_KEY,model.outfit);
  }catch{}
  status('초코가 거실에서 기다리고 있어요');
  function canDoorMove(angle){return Math.hypot(model.root.position.x-2,model.root.position.z-DOOR.z)>1.5||nav.canStand(model.root.position.x,model.root.position.z,angle);}
  return {model,command,throwBall,update,syncHand,setOutfit,canDoorMove,beginPetting,endPetting,stroke,setAutonomy,get autonomyEnabled(){return autonomyEnabled;},get isPetting(){return petting;},get focusHeight(){return model.focusHeight;},get greeting(){return mode==='greet';},get position(){return model.root.position;},get moving(){return !!route||!!jump;},get airborne(){return !!jump||model.root.position.y>.05;},get holdingBall(){return ballMode==='held';},get outfit(){return model.outfit;}};
}
