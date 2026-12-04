import { SIGNS } from './signs.js';

// Theory questions written for practice. They follow the Basic Theory Test topics,
// but always check the official handbook before your real test.
export const RULE_QUESTIONS = [
  { q: 'Which side of the road do you drive on in Singapore?', a: 'The left', wrong: ['The right', 'Either side', 'The centre'] },
  { q: 'What is the speed limit on Singapore roads when no limit sign is shown?', a: '50 km/h', wrong: ['40 km/h', '60 km/h', '70 km/h'] },
  { q: 'At a roundabout, you give way to traffic coming from your...', a: 'Right', wrong: ['Left', 'Behind', 'Nobody, you have priority'] },
  { q: 'The light turns amber as you approach the junction. What should you do?', a: 'Stop at the line, unless you are so close that stopping would be unsafe', wrong: ['Speed up to beat the red light', 'Keep going at the same speed', 'Stop in the middle of the junction'] },
  { q: 'You want to turn right at a junction with a green light but no green arrow. What do you do?', a: 'Give way to oncoming traffic, then turn when it is clear', wrong: ['Turn straight away, a green light means you have priority', 'Sound the horn and turn', 'Wait for the light to turn red'] },
  { q: 'When may you enter a yellow box junction?', a: 'Only when your exit road is clear', wrong: ['Whenever the light is green', 'Only when turning left', 'Any time, if you stop quickly'] },
  { q: 'Before moving off from the side of the road, you should...', a: 'Check your mirrors and blind spot, and signal right', wrong: ['Signal left and go', 'Sound the horn and go', 'Just drive off slowly'] },
  { q: 'Who in the car must wear a seat belt?', a: 'Everyone in the car', wrong: ['Only the driver', 'Only the front passengers', 'Only children'] },
  { q: 'Is it allowed to hold your phone to use it while driving?', a: 'No, never', wrong: ['Yes, at a red light', 'Yes, below 30 km/h', 'Yes, for short calls'] },
  { q: 'What does a double white line along the centre of the road mean?', a: 'Do not cross or straddle it, so no overtaking', wrong: ['You may overtake when it is clear', 'It is a bus lane', 'Parking is allowed'] },
  { q: 'In an automatic car, which pedal do you use your left foot for?', a: 'Neither. Use your right foot for both pedals', wrong: ['The brake', 'The accelerator', 'Both pedals'] },
  { q: 'Your automatic car is in P. What must you do before selecting D?', a: 'Press and hold the brake pedal', wrong: ['Press the accelerator', 'Pull the handbrake up harder', 'Nothing, just move the lever'] },
  { q: 'Why does an automatic car creep forward in D with no pedals pressed?', a: 'The engine idles in gear, so keep your foot on the brake when stopped', wrong: ['The handbrake is broken', 'The road is always sloped', 'It means the car is faulty'] },
];

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function makeQuiz(n = 10) {
  const signQs = SIGNS.map((s) => ({
    q: 'What does this sign mean?',
    svg: s.svg,
    a: s.name,
    wrong: shuffle(SIGNS.filter((o) => o.id !== s.id)).slice(0, 3).map((o) => o.name),
    explain: s.meaning,
  }));
  const pool = shuffle([...shuffle(signQs).slice(0, Math.ceil(n / 2)), ...shuffle(RULE_QUESTIONS).slice(0, Math.floor(n / 2))]);
  return pool.slice(0, n).map((x) => ({ ...x, options: shuffle([x.a, ...x.wrong]) }));
}
