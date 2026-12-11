(() => {
  'use strict';
  const guides = {
    shoulder: {
      title: 'Shoulder mobility', cue: 'Side and forward raises',
      instruction: 'Face the screen with both arms relaxed. After Start, lift the indicated arm to the side, then forward.',
      status: 'Camera positioning'
    },
    pushups: {
      title: 'Push-ups', cue: 'Set your high plank',
      instruction: 'Place both palms on the measuring surface. Keep your shoulders over your hands and your body in one line.',
      status: 'Hand force and movement'
    },
    jump: {
      title: 'Leg power', cue: 'Hands on hips',
      instruction: 'Face the screen with both feet flat. After Start, step into the ring and wait for the jump cue.',
      status: 'Camera positioning',poseImage:'/anovator-p-series-demo/8917/content/results/jump-camera/ready.png'
    }
  };
  window.SpecialtyContinuity = {
    preparation(id,side) {
      const guide = guides[id];
      if (id !== 'shoulder' || !['left','right'].includes(side)) return guide;
      return {...guide, cue:'Prepare your '+side+' shoulder',
        instruction:'Face the screen with both arms relaxed. Follow the guide for your '+side+' arm.'};
    }
  };
})();
