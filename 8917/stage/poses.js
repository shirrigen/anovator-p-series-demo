import * as T from './three/three.module.js';
import {balancePose} from './balance-pose.js';

export const projects=['body','bp','oxygen','posture','lung','grip','balance','agility','jump','pushups','shoulder'];
const radians=T.MathUtils.degToRad;

function buildPose(figure,id,step) {
  if(id==='balance')return balancePose(figure,1);
  return figure.compute(({aim,turn,keep,basis,twist,p})=>{
    function arm(side,upper,lower,palm,across){
      aim(side+'Arm',side+'ForeArm',upper);
      if(across)twist(side+'Arm',side+'ForeArm',side+'HandIndex1',side+'HandPinky1',across,.24);
      aim(side+'ForeArm',side+'Hand',lower);
      if(across)twist(side+'ForeArm',side+'Hand',side+'HandIndex1',side+'HandPinky1',across,.89);
      if(palm){
        if(across)basis(side+'Hand',side+'HandMiddle1',palm,across,side+'HandIndex1',side+'HandPinky1');
        else aim(side+'Hand',side+'HandMiddle1',palm);
      }
    }
    function leg(side,upper,lower){
      aim(side+'UpLeg',side+'Leg',upper); aim(side+'Leg',side+'Foot',lower);keep(side+'Foot');
    }
    function closeGrip(side,amount=.95,pointIndex=false){
      const sign=side==='Left'?1:-1;
      for(const digit of ['Middle','Ring','Pinky','Index']){
        if(digit==='Index' && pointIndex)continue;
        [.70,.93,.62].forEach((ang,j)=>turn(side+'Hand'+digit+(j+1),0,0,-sign*ang*amount));
      }
      turn(side+'HandThumb1',.15*amount,sign*-.20*amount,sign*.42*amount);
      turn(side+'HandThumb2',0,sign*-.14*amount,sign*.50*amount);
    }
    if(id==='bp'||id==='oxygen'){
      p.offset.set(0,-.395,-.10);
      turn('Spine',-.022);
      for(const [side,sign] of [['Left',1],['Right',-1]]){
        leg(side,[sign*.026,-.105,1],[sign*.024,-1,.01]);
        if(id==='bp'&&side==='Left'){
          arm(side,[.18,-.96,.42],[.035,.035,1],[.035,.03,1],[.98,.04,-.03]);
        } else {
          arm(side,[sign*.10,-1,.27],[-sign*.38,-.78,1],[-sign*.16,-.045,1],[-sign*1,-.12,-.20]);
        }
      }
      if(id==='oxygen')turn('Neck',.10);
    }else if(id==='body'){
      for(const [side,sign] of [['Left',1],['Right',-1]]){
        arm(side,[sign*.37,-1,.26],[sign*.17,-.93,.42],[sign*.07,-1,.22]);
        closeGrip(side,.88);
        aim(side+'HandThumb2',side+'HandThumb3',[-sign*.06,-.91,.39]);
        aim(side+'HandThumb3',side+'HandThumb4',[-sign*.14,-.94,.15]);
      }
    }else if(id==='grip'){
      const side=step==='left'?'Left':'Right',sign=side==='Left'?1:-1;
      arm(side,[sign*.24,-1,.06],[sign*.08,-1,.10],[sign*.05,-1,.08]);
      closeGrip(side,.96);
    }else if(id==='lung'){
      arm('Left',[.20,-.86,.73],[-.60,.90,.40],[-.35,.90,.08]);
      closeGrip('Left',.86);turn('Neck',.06);
    }else if(id==='agility'){
      turn('Spine',.035);
      arm('Right',[-.25,-.60,.67],[.12,.29,1],[.07,.36,1],[.94,.26,-.16]);closeGrip('Right',.93,true);
    }else if(id==='jump'){
      if(step==='crouch'){
        p.offset.y=-.105;turn('Spine',.14);
        for(const [side,sign] of [['Left',1],['Right',-1]]){
          leg(side,[sign*.15,-1,.62],[sign*.03,-1,-.43]);
          arm(side,[sign*.14,-1,-.37],[sign*.07,-1,-.20]);
        }
      }else for(const [side,sign] of [['Left',1],['Right',-1]]){
        leg(side,[sign*.14,-1,0],[sign*.11,-1,-.08]);
      }
    }else if(id==='pushups'&&step==='support'){
      // Rotate around the anatomical hip, with wrists and toes supporting the model.
      turn('Hips',radians(76));
      p.offset.set(0,-.59,0);
      for(const [side,sign] of [['Left',1],['Right',-1]]){
        arm(side,[sign*.21,-1,.06],[sign*.06,-1,.08],[-sign*.035,.13,1],[-sign,0,0]);
        leg(side,[sign*.027,-.35,-1],[sign*.015,-.38,-1]);
        turn(side+'Foot',radians(25));
      }
    }
  });
}

function framed(f,{at, height,yaw,pitch=4,x=.635,y=.47, offset=[0,0,0]}){
  const target=new T.Vector3();
  for(const [joint,weight] of Object.entries(at))target.addScaledVector(f.point(joint),weight);
  target.add(new T.Vector3(...offset));
  return {target,height,yaw,pitch,x,y};
}
const homeFocus={
  shoulder:['Spine2',1.77,-10,.52,.49],bp:['LeftArm',1.35,-52,.64,.40],oxygen:['LeftHand',.74,-75,.60,.58],
  posture:['Hips',2.0,-125,.64,.50],lung:['Spine2',1.24,-23,.63,.53],grip:['RightHand',.94,25,.60,.6],
  balance:['Hips',2.0,5,.63,.48],agility:['Spine2',1.52,18,.64,.48],jump:['LeftLeg',1.30,-125,.63,.51],pushups:['Spine2',1.64,21,.63,.49]
};
const plans={
  body:{at:{Hips:1},offset:[0,-.10,0],height:2.78,yaw:-11,pitch:2,x:.635,y:.425},
  shoulder:{at:{Hips:1},offset:[0,-.06,0],height:2.86,yaw:0,pitch:.5,x:.66,y:.426},
  bp:{at:{Hips:.52,Spine2:.2,LeftLeg:.28},height:3.24,yaw:-39,pitch:9,x:.70,y:.438},
  oxygen:{at:{Hips:.4,LeftHand:.34,Spine2:.26},height:3.23,yaw:-36,pitch:12,x:.72,y:.419},
  grip:{at:{Hips:.81,RightHand:.19},height:2.29,yaw:24,pitch:3,x:.62,y:.48},
  lung:{at:{Neck:.6,LeftHand:.4},height:1.55,yaw:-28,pitch:3,x:.63,y:.485},
  posture:{at:{Hips:1},offset:[0,-.08,0],height:2.85,yaw:0,pitch:1,x:.66,y:.418},
  balance:{at:{Hips:1},offset:[-.045,-.08,0],height:2.77,yaw:-10,pitch:1.5,x:.66,y:.417},
  agility:{at:{Spine2:.75,RightHand:.25},height:1.94,yaw:20,pitch:8,x:.64,y:.51},
  jump:{at:{Hips:1},offset:[0,-.08,0],height:2.84,yaw:-26,pitch:4,x:.65,y:.416},
  pushups:{at:{Hips:1},offset:[0,-.08,0],height:2.86,yaw:-22,pitch:3,x:.66,y:.416}
};
const contact={
  body:{at:{LeftHand:.48,RightHand:.52},height:1.20,yaw:-14,pitch:9,x:.59,y:.50},
  bp:{at:{LeftArm:.31,LeftForeArm:.63,LeftHand:.06},height:.94,yaw:-84,pitch:11,x:.74,y:.57},
  oxygen:{at:{LeftHandIndex2:1},height:.65,yaw:-58,pitch:28,x:.62,y:.55},
  lung:{at:{Head:.60,LeftHand:.40},height:.96,yaw:-43,pitch:2,x:.68,y:.54},
  grip:{at:{RightHandMiddle1:1},height:.78,yaw:34,pitch:0,x:.65,y:.55},
  shoulder:{at:{Spine2:.34,RightArm:.66},height:1.18,yaw:1,pitch:1,x:.62,y:.48},
  balance:{at:{LeftFoot:.5,RightFoot:.5},height:1.05,yaw:-13,pitch:12,x:.62,y:.58},
  jump:{at:{LeftLeg:.5,RightLeg:.5},height:1.48,yaw:-27,pitch:5,x:.62,y:.52},
  agility:{at:{RightHandIndex2:1},height:1.05,yaw:31,pitch:13,x:.62,y:.53},
  pushups:{at:{Hips:1},height:3.44,yaw:-60,pitch:22,x:.51,y:.48},
  posture:{at:{Hips:1},offset:[0,-.08,0],height:2.85,yaw:-90,pitch:1,x:.66,y:.418}
};

export function destination(f,variant,mode,id,step){
  const neutral=mode==='home';
  const pose=neutral?f.blank():buildPose(f,id,step);
  pose.footPlant = !neutral && (id==='bp' || id==='oxygen');
  f.apply(pose);
  let spec;
  if(neutral && variant==='motion' && (id==='body'||id==='posture')){
    // Keep the original front and rear bearings, with space below both feet.
    spec={at:{Hips:1},offset:[0,-.08,0],height:3.76,
      yaw:id==='body'?-18:homeFocus.posture[2],pitch:5,x:id==='body'?.568:.552,y:.319};
  }else if(neutral && id==='body'){
    const arc=variant!=='plane';
    spec={at:{Hips:1},offset:[0,-.10,0],height:arc?2.04:1.56,yaw:arc?-18:-52,pitch:1.5,x:arc?.50:.675,y:arc?.541:.701};
  }else if(neutral){
    const [joint,height,yaw,x,y]=homeFocus[id]||homeFocus.shoulder;
    spec={at:{[joint]:1},height,yaw,pitch:4,x:variant==='plane'?Math.min(.73,x+.045):x,y};
  }else {
    spec={...(plans[id]||plans.body)};
    if(step==='contact')Object.assign(spec,contact[id]);
    if(id==='body'){
      if(step==='thumbs')spec={at:{LeftHandThumb3:.64,LeftHandIndex1:.36},height:.53,yaw:-16,pitch:20,x:.64,y:.55};
      if(step==='fingers')spec={at:{RightHandMiddle1:.74,RightHandIndex1:.26},height:.48,yaw:-50,pitch:-18,x:.64,y:.55};
      if(step==='arms')spec={at:{Hips:.48,Spine2:.52},height:1.72,yaw:-9,pitch:2,x:.60,y:.49};
      if(step==='feet')spec={at:{LeftFoot:.5,RightFoot:.5},height:1.13,yaw:-18,pitch:45,x:.61,y:.56};
    }
    if(id==='posture'&&step==='side')spec.yaw=-90;
    if(id==='grip'&&step==='left'){
      spec.yaw=-24;spec.at={Hips:.81,LeftHand:.19};
    }
    if(id==='pushups'&&step==='support')Object.assign(spec,contact.pushups);
  }
  let equipment=[];
  if(!neutral){
    if(id==='bp')equipment=['chair','table','cuff'];
    if(id==='oxygen')equipment=['chair','clip'];
    if(id==='body')equipment=['electrodes'];
    if(id==='grip')equipment=[step==='left'?'gripLeft':'gripRight'];
    if(id==='lung')equipment=['mouthpiece'];
  }
  return {pose,camera:framed(f,spec),equipment};
}

