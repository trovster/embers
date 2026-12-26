import './style.css'
import { Game } from './game/Game.ts'
import type { Mode } from './sim/Run.ts'

// Full height on the iPhone home screen: see the trovster-games skill.
if ((navigator as Navigator & { standalone?: boolean }).standalone) {
  const root = document.documentElement
  root.classList.add('standalone')
  const fit = () => {
    const short = Math.min(screen.width, screen.height), long = Math.max(screen.width, screen.height), w = root.clientWidth
    root.style.setProperty('--app-h', w === short ? `${long}px` : w === long ? `${short}px` : '100%')
  }
  new ResizeObserver(fit).observe(root)
  addEventListener('load', fit)
}

// ?seed=7 picks the forest, ?mode=night|endless|wander starts straight away, ?from=1600 starts that far along, ?heat=20 sets the fire,
// ?bot flies by itself, ?stats shows the numbers and ?touch=1 uses the settings for phones.
const params = new URLSearchParams(location.search), app = document.getElementById('app')!
const number = (key: string) => { const v = params.get(key); return v && Number.isFinite(Number(v)) ? Number(v) : undefined }
try {
  const from = number('from'), mode = (['night', 'endless', 'wander'] as Mode[]).find(m => m === params.get('mode'))
  const game = new Game(app, { seed: number('seed'), from: from && Math.max(1, from), heat: number('heat'), mode: mode ?? (from ? 'night' : undefined), bot: params.has('bot'), stats: params.has('stats'), touch: params.has('touch') })
  if (import.meta.env.DEV) Object.assign(window, { game })
  if (import.meta.hot) import.meta.hot.dispose(() => game.dispose())
} catch (error) {
  app.dataset.state = 'failed'
  document.getElementById('splash')!.innerHTML = '<p>Embers needs WebGL. Turn on graphics acceleration in your browser, then reload.</p>'
  console.error(error)
}

// Offline: sw.js (emitted by the build) stores the whole game. Needs https or localhost.
if (import.meta.env.PROD && 'serviceWorker' in navigator) void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`)
