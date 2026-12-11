(function (root) {
  'use strict';

  // phase describes when to follow a cue. Guide buttons only change what is shown.
  function step(label, labelZh, detail, detailZh, phase = 'prepare', camera = null) {
    return { label, labelZh, detail, detailZh, phase, camera };
  }

  function device(key, name, waiting, ready, gate) {
    return { key, name, waiting, ready, gate, statusSource: 'settings.peripherals' };
  }

  const projects = [
    {
      id: 'body', presentation: 'static', label: 'Body composition', zh: '体成分',

    },
    {
      id: 'bp', label: 'Blood pressure', zh: '血压',
      title: 'Fit the cuff.', titleZh: '戴好袖带。', kind: 'accessory',
      note: 'Rest 5 minutes, then tap Start.', noteZh: '休息 5 分钟后点按开始。',
      steps: [
        step('Bare upper arm.', '露出上臂。', 'Keep the cuff at heart level.', '袖带保持在心脏高度。'),
        step('Sit with support.', '坐稳并靠好。', 'Support your back and arm. Keep both feet flat.', '靠住椅背，手臂有支撑，双脚平放。')
      ],
      device: device('cuff', 'Monitor', 'Monitor not connected', 'Monitor connected', 'prerequisites'),

    },
    {
      id: 'oxygen', label: 'Oxygen & pulse', zh: '血氧与脉搏',
      title: 'Put on the finger clip.', titleZh: '戴上指夹。', kind: 'accessory',
      steps: [
        step('Rest your hand.', '放松手部。', 'Sit with your hand resting on your thigh.', '坐下，将手放在大腿上。'),
        step('Tap Start. Keep still.', '点按开始，保持静止。', 'Leave the clip in place.', '保持佩戴指夹。')
      ],
      device: device('oximeter', 'Oximeter', 'Oximeter disconnected', 'Oximeter connected', 'ready-screen'),

    },
    {
      id: 'posture', presentation: 'camera', label: 'Body posture', zh: '体态与围度',

    },
    {
      id: 'shoulder', presentation: 'camera', label: 'Shoulder mobility', zh: '肩关节活动度',

    },
    {
      id: 'lung', label: 'Lung capacity', zh: '肺活量',
      title: 'Get the mouthpiece ready.', titleZh: '准备好吹嘴。', kind: 'accessory',
      steps: [step('Wait for the cue.', '等候吹气提示。', 'Have the spirometer mouthpiece ready.', '将肺活量计吹嘴准备好。'),
        step('Breathe in, then blow steadily.', '吸足气，再持续吹气。', 'Blow into the mouthpiece when prompted.', '出现提示后，向吹嘴持续吹气。', 'after-start')],
      device: device('spirometer', 'Spirometer', 'Spirometer not connected', 'Spirometer connected', 'prerequisites'),

    },
    {
      id: 'grip', label: 'Grip strength', zh: '握力',
      title: 'Adjust the grip to fit.', titleZh: '调整握柄。', kind: 'hand',
      note: 'Grip demonstration pending a reference photo.', noteZh: '握持演示待实拍确认。',
      steps: [step('Stand tall.', '自然站直。', 'Keep your feet hip-width apart.', '双脚与髋同宽。'),
        step('Keep your arm straight.', '手臂伸直垂于体侧。', 'Keep the meter clear of your leg. Press Start before squeezing.', '握力计与腿留出空隙。点按开始后再发力。')],
      choices: { key: 'grip', initial: 'left', options: [
        { value: 'left', label: 'Left', zh: '左手' }, { value: 'right', label: 'Right', zh: '右手' }
      ] },
      device: device('dynamometer', 'Grip meter', 'Grip meter not connected', 'Grip meter connected', 'prerequisites'),
      connecting: { label: 'Connecting to grip meter…', detail: 'Turn on the meter and keep it nearby.' },

    },
    {
      id: 'balance', label: 'Balance assessment', zh: '平衡能力',
      title: 'Stand on one leg.', titleZh: '单脚站立。', kind: 'motion',
      steps: [step('Palms together at chest height.', '双掌在胸前合十。', 'After you tap Start, lift one foot. Close your eyes and hold for 10 seconds.', '点开始后抬起一只脚，闭眼保持 10 秒。')],

    },
    {
      id: 'agility', label: 'Reaction test', zh: '敏捷反应',
      title: 'Stand within reach.', titleZh: '站到能触及屏幕的位置。', kind: 'screen',
      steps: [step('Check your reach.', '确认可触达范围。', 'Stand where you can reach the whole grid.', '站在能触及整个网格的位置。'),
        step('Tap the lit square.', '点按亮起的方格。', 'Wait for a square to light up before tapping.', '等方格亮起后再点击。', 'after-start')],

    },
    {
      id: 'pushups', presentation: 'sport-stage', label: 'Push-ups', zh: '俯卧撑',

    },
    {
      id: 'jump', presentation: 'sport-stage', label: 'Leg power', zh: '下肢爆发力',

    }
  ];

  root.PrepProjects = projects.map(project => ({
    hostId: project.id, primary: 'Start', device: null, ...project
  }));
})(window);
